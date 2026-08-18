/**
 * PM2 process config for production. Run `bun run build` first, then:
 *   pm2 start ecosystem.config.cjs
 */
module.exports = {
  apps: [
    {
      name: "object-storage-reconciler",
      script: "bun",
      args: "run dist/index.js",
      interpreter: "none",
      watch: false,
    },
  ],
};
