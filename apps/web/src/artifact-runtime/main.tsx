import "@tailwindcss/browser";
import * as LucideReact from "lucide-react";
import * as React from "react";
import * as ReactDom from "react-dom";
import * as ReactDomClient from "react-dom/client";
import * as ReactJsxRuntime from "react/jsx-runtime";
import * as Recharts from "recharts";
import { transform, type Transform } from "sucrase";
import type { ReactArtifactSource } from "./source.ts";

declare global {
  interface Window {
    tetherboxArtifact?: ReactArtifactSource;
  }
}

const MODULES: Readonly<Record<string, unknown>> = {
  react: React,
  "react/jsx-runtime": ReactJsxRuntime,
  "react-dom": ReactDom,
  "react-dom/client": ReactDomClient,
  recharts: Recharts,
  "lucide-react": LucideReact,
};

function requireModule(name: string): unknown {
  if (!Object.hasOwn(MODULES, name)) {
    throw new Error(
      `Cannot import "${name}". Available modules: ${Object.keys(MODULES).join(", ")}.`,
    );
  }

  return MODULES[name];
}

function loadComponent({ source, filename }: ReactArtifactSource): React.ComponentType {
  const transforms: Transform[] = filename.toLowerCase().endsWith(".tsx")
    ? ["typescript", "jsx", "imports"]
    : ["jsx", "imports"];
  const { code } = transform(source, {
    transforms,
    jsxRuntime: "automatic",
    production: true,
    filePath: filename,
  });
  const module = { exports: {} as Record<string, unknown> };

  new Function("require", "module", "exports", code)(requireModule, module, module.exports);

  const component = module.exports.default;
  const isComponent =
    typeof component === "function" ||
    (typeof component === "object" && component !== null && "$$typeof" in component);

  if (!isComponent) {
    throw new Error("The artifact must export a React component as its default export.");
  }

  return component as React.ComponentType;
}

function ErrorView({ error }: { error: unknown }) {
  return (
    <pre className="m-4 whitespace-pre-wrap rounded-md border border-red-300 bg-red-50 p-4 font-mono text-sm text-red-800">
      {error instanceof Error ? error.message : String(error)}
    </pre>
  );
}

class ErrorBoundary extends React.Component<{ children: React.ReactNode }, { error: unknown }> {
  override state: { error: unknown } = { error: undefined };

  static getDerivedStateFromError(error: unknown) {
    return { error };
  }

  override render() {
    return this.state.error === undefined ? (
      this.props.children
    ) : (
      <ErrorView error={this.state.error} />
    );
  }
}

function mount() {
  const root = ReactDomClient.createRoot(document.getElementById("root") ?? document.body);

  try {
    if (window.tetherboxArtifact === undefined) {
      throw new Error("The artifact document did not include a source.");
    }

    const Component = loadComponent(window.tetherboxArtifact);

    root.render(
      <ErrorBoundary>
        <Component />
      </ErrorBoundary>,
    );
  } catch (error) {
    root.render(<ErrorView error={error} />);
  }
}

mount();
