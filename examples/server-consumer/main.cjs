'use strict';

const { serve } = require('./sdk/server.cjs');

async function main() {
  const { hover } = await import('./generated/server_dash_consumer.mjs');
  try {
    process.exitCode = await serve({ hover });
  } finally {
    process.stdin.destroy();
  }
}

main().catch(() => {
  process.stderr.write('Could not start the language server.\n');
  process.exitCode = 1;
});
