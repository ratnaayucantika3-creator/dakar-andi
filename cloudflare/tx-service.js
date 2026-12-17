import {
  hydrateEmployeeRow,
  normalizeAppSettings,
  normalizeOfficeRow,
  normalizePkwtRow,
} from './domain.js';
import {
  isMissingTableError,
  sbCount,
  sbDelete,
  sbInsert,
  sbSelect,
  sbSelectOne,
  sbUpdate,
  sbUpsert,
} from './supabase-client.js';

function eq(val) {
  return `eq.${val}`;
}

export function buildTxId() {
  const bytes = new Uint8Array(7);
  crypto.getRandomValues(bytes);
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `tx_${hex}`;
}

export async function recordCfTransaction(env, entry) {
  try {
    const tx_id = buildTxId();
    await sbInsert(env, 'db_transactions', {
      tx_id,
      action_type: String(entry.action_type || 'UPDATE').toUpperCase(),
      entity_type: String(entry.entity_type || 'unknown'),
      entity_id: entry.entity_id !== null && entry.entity_id !== undefined ? Number(entry.entity_id) : null,
      actor: String(entry.actor || 'HR Admin'),
      summary: String(entry.summary || ''),
      before_snapshot: entry.before_snapshot ?? null,
      after_snapshot: entry.after_snapshot ?? null,
    });
    return tx_id;
  } catch (err) {
    if (!isMissingTableError(err)) {
      console.error('[CF TX LOG ERROR]', err?.message || err);
    }
    return null;
  }
}

export async function listCfTransactions(env, limit = 60, entityType = 'all') {
  const safeLimit = Math.min(200, Math.max(1, Number(limit) || 60));
  try {
    const query = { order: 'id.desc', limit: safeLimit };
    if (entityType && entityType !== 'all') {
      query.entity_type = eq(entityType);
    }
    const rows = await sbSelect(env, 'db_transactions', query);
    return rows.map((r) => ({
      ...r,
      rolled_back: Boolean(r.rolled_back),
      can_rollback: !r.rolled_back && (r.before_snapshot !== null || r.action_type === 'INSERT'),
    }));
  } catch (err) {
    if (isMissingTableError(err)) return [];
    throw err;
  }
}

export async function getCfStorageStatus(env) {
  const cutoffIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  try {
    const [totalTransactions, olderThan30DaysCount, oldestRows] = await Promise.all([
      sbCount(env, 'db_transactions'),
      sbCount(env, 'db_transactions', { created_at: `lte.${cutoffIso}` }),
      sbSelect(env, 'db_transactions', { select: 'created_at', order: 'id.asc', limit: 1 }),
    ]);

    return {
      runtime: 'cloudflare-pages',
      backupDir: 'Download JSON / Cloudflare R2',
      disk: {
        totalBytes: 0,
        freeBytes: 0,
        usedBytes: 0,
        freePct: 100,
        usedPct: 0,
        lowSpace: false,
      },
      dbSizeMb: 0,
      dbThresholdMb: 50,
      totalTransactions,
      olderThan30DaysCount,
      oldestTransactionAt: oldestRows[0]?.created_at || null,
      needsBackup: olderThan30DaysCount > 0 || totalTransactions > 1000,
      triggerReason: olderThan30DaysCount > 0 ? 'age_30_days' : totalTransactions > 1000 ? 'tx_volume_limit' : null,
      files: [],
    };
  } catch (err) {
    if (isMissingTableError(err)) {
      return {
        runtime: 'cloudflare-pages',
        backupDir: 'Jalankan database/supabase-cloudflare-migration.sql',
        disk: { totalBytes: 0, freeBytes: 0, usedBytes: 0, freePct: 100, usedPct: 0, lowSpace: false },
        dbSizeMb: 0,
        dbThresholdMb: 50,
        totalTransactions: 0,
        olderThan30DaysCount: 0,
        oldestTransactionAt: null,
        needsBackup: false,
        triggerReason: null,
        files: [],
      };
    }
    throw err;
  }
}

export async function rollbackCfTransaction(env, txId, actor = 'HR Admin') {
  const row = await sbSelectOne(env, 'db_transactions', { tx_id: eq(txId) });
  if (!row) {
    const err = new Error('Transaksi tidak ditemukan.');
    err.status = 404;
    throw err;
  }
  if (row.rolled_back) {
    const err = new Error('Transaksi ini sudah pernah di-rollback.');
    err.status = 400;
    throw err;
  }

  const before = row.before_snapshot || null;
  const after = row.after_snapshot || null;

  switch (row.entity_type) {
    case 'employee': {
      if (row.action_type === 'DELETE' && before?.employee) {
        const e = before.employee;
        await sbUpsert(
          env,
          'employees',
          {
            id: e.id,
            office_id: e.office_id,
            nama_karyawan: e.nama_karyawan,
            jabatan: e.jabatan,
            nib: e.nib,
            no_ktp: e.no_ktp,
            tempat_lahir: e.tempat_lahir,
            tanggal_lahir: e.tanggal_lahir,
            alamat: e.alamat,
            no_hp: e.no_hp,
            jenis_kelamin: e.jenis_kelamin,
            agama: e.agama,
            status_pernikahan: e.status_pernikahan,
            bank: e.bank,
            no_rekening: e.no_rekening,
            rekening_pribadi: e.rekening_pribadi || '',
            note: e.note || 'BSM',
            no_kpk_bpjstk: e.no_kpk_bpjstk || '',
            no_jkn_bpjs_kes: e.no_jkn_bpjs_kes || '',
            status_karyawan: e.status_karyawan || 'aktif',
            created_at: e.created_at || new Date().toISOString(),
            updated_at: new Date().toISOString(),
          },
          'id'
        );
        if (Array.isArray(before.pkwts) && before.pkwts.length > 0) {
          await sbUpsert(env, 'pkwt_contracts', before.pkwts, 'id');
        }
        if (before.resignation) {
          await sbUpsert(env, 'resignations', before.resignation, 'id');
        }
        if (Array.isArray(before.resignation_history) && before.resignation_history.length > 0) {
          await sbUpsert(env, 'resignation_history', before.resignation_history, 'id');
        }
        break;
      }
      if (row.action_type === 'UPDATE' && before?.employee) {
        const e = before.employee;
        await sbUpdate(
          env,
          'employees',
          { id: eq(e.id) },
          {
            office_id: e.office_id,
            nama_karyawan: e.nama_karyawan,
            jabatan: e.jabatan,
            nib: e.nib,
            no_ktp: e.no_ktp,
            tempat_lahir: e.tempat_lahir,
            tanggal_lahir: e.tanggal_lahir,
            alamat: e.alamat,
            no_hp: e.no_hp,
            jenis_kelamin: e.jenis_kelamin,
            agama: e.agama,
            status_pernikahan: e.status_pernikahan,
            bank: e.bank,
            no_rekening: e.no_rekening,
            rekening_pribadi: e.rekening_pribadi || '',
            note: e.note || 'BSM',
            no_kpk_bpjstk: e.no_kpk_bpjstk || '',
            no_jkn_bpjs_kes: e.no_jkn_bpjs_kes || '',
            status_karyawan: e.status_karyawan || 'aktif',
            updated_at: new Date().toISOString(),
          }
        );
        break;
      }
      if (row.action_type === 'INSERT' && after?.employee?.id) {
        await sbDelete(env, 'employees', { id: eq(after.employee.id) });
        break;
      }
      throw new Error('Snapshot transaksi karyawan tidak lengkap untuk rollback.');
    }

    case 'office': {
      if (row.action_type === 'DELETE' && before?.office) {
        await sbUpsert(env, 'offices', { ...before.office, updated_at: new Date().toISOString() }, 'id');
        break;
      }
      if (row.action_type === 'UPDATE' && before?.office) {
        const { id, ...patch } = before.office;
        await sbUpdate(env, 'offices', { id: eq(id) }, { ...patch, updated_at: new Date().toISOString() });
        break;
      }
      if (row.action_type === 'INSERT' && after?.office?.id) {
        const used = await sbCount(env, 'employees', { office_id: eq(after.office.id) });
        if (used > 0) throw new Error('Tidak dapat rollback kantor baru karena sudah memiliki karyawan.');
        await sbDelete(env, 'offices', { id: eq(after.office.id) });
        break;
      }
      throw new Error('Snapshot kantor tidak tersedia.');
    }

    case 'pkwt': {
      if (row.action_type === 'DELETE' && before?.pkwt) {
        await sbUpsert(env, 'pkwt_contracts', before.pkwt, 'id');
        break;
      }
      if (row.action_type === 'UPDATE' && before?.pkwt) {
        const { id, ...patch } = before.pkwt;
        await sbUpdate(env, 'pkwt_contracts', { id: eq(id) }, patch);
        break;
      }
      if (row.action_type === 'INSERT' && after?.pkwt?.id) {
        await sbDelete(env, 'pkwt_contracts', { id: eq(after.pkwt.id) });
        break;
      }
      throw new Error('Snapshot PKWT tidak tersedia.');
    }

    case 'resignation': {
      const items = Array.isArray(before?.items) ? before.items : before?.employee ? [before] : [];
      if (items.length === 0) throw new Error('Snapshot status keluar tidak tersedia.');
      for (const item of items) {
        const emp = item.employee;
        if (!emp) continue;
        await sbUpdate(env, 'employees', { id: eq(emp.id) }, {
          status_karyawan: emp.status_karyawan || 'aktif',
          updated_at: new Date().toISOString(),
        });
        await sbDelete(env, 'resignations', { employee_id: eq(emp.id) });
        if (item.resignation) {
          await sbUpsert(env, 'resignations', item.resignation, 'id');
        }
      }
      break;
    }

    case 'position': {
      if (row.action_type === 'DELETE' && before?.position) {
        await sbUpsert(env, 'positions', before.position, 'id');
        break;
      }
      if (row.action_type === 'UPDATE' && before?.position) {
        await sbUpdate(env, 'positions', { id: eq(before.position.id) }, {
          nama_jabatan: before.position.nama_jabatan,
          departemen: before.position.departemen || 'Operasional',
        });
        break;
      }
      if (row.action_type === 'INSERT' && after?.position?.id) {
        await sbDelete(env, 'positions', { id: eq(after.position.id) });
        break;
      }
      throw new Error('Snapshot jabatan tidak tersedia.');
    }

    case 'religion': {
      if (row.action_type === 'DELETE' && before?.religion) {
        await sbUpsert(env, 'religions', before.religion, 'id');
        break;
      }
      if (row.action_type === 'UPDATE' && before?.religion) {
        await sbUpdate(env, 'religions', { id: eq(before.religion.id) }, { nama_agama: before.religion.nama_agama });
        break;
      }
      if (row.action_type === 'INSERT' && after?.religion?.id) {
        await sbDelete(env, 'religions', { id: eq(after.religion.id) });
        break;
      }
      throw new Error('Snapshot agama tidak tersedia.');
    }

    case 'settings': {
      if (before?.settings && typeof before.settings === 'object') {
        const nowIso = new Date().toISOString();
        const rows = Object.entries(before.settings).map(([k, v]) => ({
          setting_key: k,
          setting_value: String(v ?? ''),
          updated_at: nowIso,
        }));
        if (rows.length > 0) await sbUpsert(env, 'app_settings', rows, 'setting_key');
        break;
      }
      throw new Error('Snapshot pengaturan tidak tersedia.');
    }

    default:
      throw new Error(`Rollback untuk tipe "${row.entity_type}" belum didukung.`);
  }

  await sbUpdate(
    env,
    'db_transactions',
    { id: eq(row.id) },
    {
      rolled_back: true,
      rolled_back_at: new Date().toISOString(),
      rolled_back_by: String(actor || 'HR Admin'),
    }
  );

  return {
    tx_id: row.tx_id,
    entity_type: row.entity_type,
    entity_id: row.entity_id,
    summary: `Rollback ${row.action_type} ${row.entity_type}: ${row.summary}`,
  };
}

export async function exportCfTransactionBackup(env) {
  const cutoffIso = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
  const [
    transactions,
    offices,
    employees,
    pkwt_contracts,
    resignations,
    resignation_history,
    positions,
    religions,
    app_settings,
  ] = await Promise.all([
    sbSelect(env, 'db_transactions', { order: 'id.asc' }).catch(() => []),
    sbSelect(env, 'offices', { order: 'id.asc' }),
    sbSelect(env, 'employees', { order: 'id.asc' }),
    sbSelect(env, 'pkwt_contracts', { order: 'id.asc' }),
    sbSelect(env, 'resignations', { order: 'id.asc' }),
    sbSelect(env, 'resignation_history', { order: 'id.asc' }),
    sbSelect(env, 'positions', { order: 'id.asc' }).catch(() => []),
    sbSelect(env, 'religions', { order: 'id.asc' }).catch(() => []),
    sbSelect(env, 'app_settings', { order: 'setting_key.asc' }).catch(() => []),
  ]);

  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
  const filename = `bsm-tx-backup-${stamp}.json`;

  const expiredIds = transactions
    .filter((t) => t.created_at && t.created_at <= cutoffIso)
    .map((t) => t.id);

  if (expiredIds.length > 0) {
    await sbDelete(env, 'db_transactions', { created_at: `lte.${cutoffIso}` }).catch(() => {});
  }

  const backupDoc = {
    app: 'One BSM HRIS & PKWT',
    runtime: 'cloudflare-pages',
    exportedAt: new Date().toISOString(),
    transactionCount: transactions.length,
    prunedExpiredCount: expiredIds.length,
    transactions,
    snapshot: {
      offices,
      employees,
      pkwt_contracts,
      resignations,
      resignation_history,
      positions,
      religions,
      app_settings,
    },
  };

  if (env?.BACKUP_BUCKET?.put) {
    try {
      await env.BACKUP_BUCKET.put(filename, JSON.stringify(backupDoc, null, 2), {
        httpMetadata: { contentType: 'application/json' },
      });
    } catch {
    }
  }

  return {
    backedUp: true,
    filename,
    archivedCount: transactions.length,
    prunedCount: expiredIds.length,
    backupDoc,
    status: await getCfStorageStatus(env),
  };
}

export function buildCfDashboardPayload(officeIdFilter, monthsRange, offices, allEmployees) {
  const mapPoints = offices.map((o) => {
    const areaEmps = allEmployees.filter((e) => e.office_id === o.id);
    const aktif = areaEmps.filter((e) => e.status_karyawan === 'aktif');
    const keluar = areaEmps.filter((e) => e.status_karyawan === 'keluar');
    const merah = aktif.filter((e) => e.status_sisa_kontrak === 'merah').length;
    const kuning = aktif.filter((e) => e.status_sisa_kontrak === 'kuning').length;
    const hijau = aktif.filter((e) => e.status_sisa_kontrak === 'hijau').length;

    const minMp = Math.max(0, Number(o.min_manpower) || 0);
    const deficit = minMp > 0 ? Math.max(0, minMp - aktif.length) : 0;

    return {
      ...o,
      min_manpower: minMp,
      deficit_manpower: deficit,
      total_aktif: aktif.length,
      total_resign: keluar.length,
      kontrak_merah: merah,
      kontrak_kuning: kuning,
      kontrak_hijau: hijau,
      bsm_count: aktif.filter((e) => e.note === 'BSM').length,
      handover_count: aktif.filter((e) => e.note === 'Handover').length,
      severity: merah > 0 ? 'merah' : kuning > 0 ? 'kuning' : 'hijau',
    };
  });

  const understaffedAreas = mapPoints
    .filter((m) => (!officeIdFilter || m.id === officeIdFilter) && m.min_manpower > 0 && m.total_aktif < m.min_manpower)
    .sort((a, b) => b.deficit_manpower - a.deficit_manpower || a.nama_area.localeCompare(b.nama_area));

  const scoped = officeIdFilter ? allEmployees.filter((e) => e.office_id === officeIdFilter) : allEmployees;
  const activeList = scoped.filter((e) => e.status_karyawan === 'aktif');
  const resignedList = scoped.filter((e) => e.status_karyawan === 'keluar');

  const kontrakMerah = activeList.filter((e) => e.status_sisa_kontrak === 'merah');
  const kontrakKuning = activeList.filter((e) => e.status_sisa_kontrak === 'kuning');
  const kontrakHijau = activeList.filter((e) => e.status_sisa_kontrak === 'hijau');

  const jabatanMap = new Map();
  for (const emp of activeList) {
    jabatanMap.set(emp.jabatan, (jabatanMap.get(emp.jabatan) || 0) + 1);
  }
  const jabatanChart = [...jabatanMap.entries()]
    .map(([jabatan, total]) => ({ jabatan, total }))
    .sort((a, b) => b.total - a.total);

  const wibNow = new Date(Date.now() + 7 * 3600 * 1000);
  const monthLabels = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const buckets = [];
  for (let i = monthsRange - 1; i >= 0; i--) {
    const dt = new Date(Date.UTC(wibNow.getUTCFullYear(), wibNow.getUTCMonth() - i, 1));
    const key = `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`;
    buckets.push({
      key,
      label: `${monthLabels[dt.getUTCMonth()]} ${String(dt.getUTCFullYear()).slice(-2)}`,
      join: 0,
      resign: 0,
    });
  }
  const bucketMap = new Map(buckets.map((b) => [b.key, b]));

  for (const emp of scoped) {
    if (emp.join_date) {
      const joinKey = String(emp.join_date).slice(0, 7);
      if (bucketMap.has(joinKey)) bucketMap.get(joinKey).join += 1;
    }
    if (emp.status_karyawan === 'keluar' && emp.tanggal_resign) {
      const resignKey = String(emp.tanggal_resign).slice(0, 7);
      if (bucketMap.has(resignKey)) bucketMap.get(resignKey).resign += 1;
    }
  }

  const exitCategoryMap = new Map();
  for (const r of resignedList) {
    const cat = r.kategori_keluar || 'Resign';
    exitCategoryMap.set(cat, (exitCategoryMap.get(cat) || 0) + 1);
  }

  const urgentContracts = [...kontrakMerah, ...kontrakKuning]
    .sort((a, b) => (a.sisa_kontrak_hari ?? 9999) - (b.sisa_kontrak_hari ?? 9999))
    .slice(0, 12);

  return {
    liveAt: new Date().toISOString(),
    filterOfficeId: officeIdFilter,
    kpi: {
      totalAktif: activeList.length,
      totalResign: resignedList.length,
      totalBsm: activeList.filter((e) => e.note === 'BSM').length,
      totalHandover: activeList.filter((e) => e.note === 'Handover').length,
      kontrakMerah: kontrakMerah.length,
      kontrakKuning: kontrakKuning.length,
      kontrakHijau: kontrakHijau.length,
      totalArea: offices.length,
      totalUnderstaffed: understaffedAreas.length,
      totalDeficitManpower: understaffedAreas.reduce((sum, m) => sum + m.deficit_manpower, 0),
    },
    mapPoints,
    understaffedAreas,
    jabatanChart,
    joinVsResignChart: buckets,
    exitCategories: [...exitCategoryMap.entries()].map(([kategori, total]) => ({ kategori, total })),
    urgentContracts,
    resignedPreview: resignedList.sort((a, b) => (b.tanggal_resign || '').localeCompare(a.tanggal_resign || '')),
  };
}

export { hydrateEmployeeRow, normalizeAppSettings, normalizeOfficeRow, normalizePkwtRow };
