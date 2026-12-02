export const repoUrl = "https://github.com/ZachMcM/tetherbox";
export const docsUrl = `${repoUrl}/blob/main/docs`;
export const installCommand = "npx @tetherbox/cli@latest install";

const productionHost = process.env.VERCEL_PROJECT_PRODUCTION_URL;

export const siteUrl = new URL(
  productionHost === undefined ? "http://localhost:3100" : `https://${productionHost}`,
);

export const siteDescription =
  "Tetherbox is a self-hosted personal agent for engineers. It runs every turn on a Linux VM you control and keeps your secrets with the daemon.";
