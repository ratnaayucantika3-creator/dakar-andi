import { createApp } from '../../cloudflare/app.js';

const app = createApp();

export function onRequest(context) {
  return app.fetch(context.request, context.env, {
    waitUntil: context.waitUntil.bind(context),
    passThroughOnException: context.passThroughOnException.bind(context),
  });
}
