export const repoUrl = "https://github.com/ZachMcM/tetherbox";
export const docsUrl = `${repoUrl}/blob/main/docs`;
export const installCommand =
  "curl -fsSL https://raw.githubusercontent.com/ZachMcM/tetherbox/main/install.sh | sh";

const productionHost = process.env.VERCEL_PROJECT_PRODUCTION_URL;

export const siteUrl = new URL(
  productionHost === undefined ? "http://localhost:3100" : `https://${productionHost}`,
);

export const siteDescription =
  "Tetherbox is an open-source, always-on agent for engineers, on a VPS you own. It watches your repos, CI, and inbox, hands coding work to the agents you already use, and texts you when something needs you. API keys and OAuth tokens you store in Tetherbox stay in a separate daemon the agent can't read.";
