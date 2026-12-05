export const repoUrl = "https://github.com/ZachMcM/tetherbox";
export const docsUrl = `${repoUrl}/blob/main/docs`;
export const installCommand =
  "curl -fsSL https://raw.githubusercontent.com/ZachMcM/tetherbox/main/install.sh | sh";

const productionHost = process.env.VERCEL_PROJECT_PRODUCTION_URL;

export const siteUrl = new URL(
  productionHost === undefined ? "http://localhost:3100" : `https://${productionHost}`,
);

export const siteDescription =
  "Tetherbox is an open-source personal agent that runs on a 1 GB RAM Linux VM. Bring your own model and keys. The agent uses your accounts without ever seeing the keys.";
