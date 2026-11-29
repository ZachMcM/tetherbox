export interface ReactArtifactSource {
  source: string;
  filename: string;
}

function inlineScriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, "\\u003c");
}

export function reactArtifactDocument(artifact: ReactArtifactSource): string {
  return `<!doctype html>
<html>
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
  </head>
  <body>
    <div id="root"></div>
    <script>window.tetherboxArtifact = ${inlineScriptJson(artifact)};</script>
    <script src="/artifact-runtime.js"></script>
  </body>
</html>`;
}
