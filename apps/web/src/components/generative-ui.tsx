import { Component, type ReactNode } from "react";
import { defineRegistry, JSONUIProvider, Renderer, type Spec } from "@json-render/react";
import { tetherboxUiCatalog } from "@tetherbox/core/app";
import {
  AlertCircleIcon,
  ArrowDownRightIcon,
  ArrowUpRightIcon,
  MinusIcon,
  PanelRightOpenIcon,
} from "lucide-react";
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  Pie,
  PieChart,
  XAxis,
  YAxis,
} from "recharts";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@tetherbox/ui/components/accordion";
import { Alert, AlertDescription, AlertTitle } from "@tetherbox/ui/components/alert";
import { Badge } from "@tetherbox/ui/components/badge";
import { Button } from "@tetherbox/ui/components/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@tetherbox/ui/components/card";
import {
  ChartContainer,
  ChartLegend,
  ChartLegendContent,
  ChartTooltip,
  ChartTooltipContent,
  type ChartConfig,
} from "@tetherbox/ui/components/chart";
import { Progress, ProgressLabel, ProgressValue } from "@tetherbox/ui/components/progress";
import { Separator } from "@tetherbox/ui/components/separator";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@tetherbox/ui/components/table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@tetherbox/ui/components/tabs";

const CHART_COLORS = [
  "var(--chart-1)",
  "var(--chart-2)",
  "var(--chart-3)",
  "var(--chart-4)",
  "var(--chart-5)",
] as const;

function chartColorAt(index: number, explicit?: string): string {
  return explicit ?? CHART_COLORS[index % CHART_COLORS.length] ?? "var(--chart-1)";
}

const GAP_CLASSES = {
  sm: "gap-2",
  md: "gap-3",
  lg: "gap-5",
} as const;

const ALIGN_CLASSES = {
  start: "items-start",
  center: "items-center",
  end: "items-end",
  stretch: "items-stretch",
} as const;

const GRID_COL_CLASSES = {
  1: "grid-cols-1",
  2: "grid-cols-1 sm:grid-cols-2",
  3: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-3",
  4: "grid-cols-1 sm:grid-cols-2 lg:grid-cols-4",
} as const;

const CELL_ALIGN_CLASSES = {
  left: "text-left",
  center: "text-center",
  right: "text-right",
} as const;

function formatCellValue(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) {
    return "—";
  }

  if (typeof value === "boolean") {
    return value ? "Yes" : "No";
  }

  return String(value);
}

const { registry: tetherboxUiRegistry } = defineRegistry(tetherboxUiCatalog, {
  components: {
    Stack: ({ props, children }) => {
      const directionClass = props.direction === "horizontal" ? "flex-row" : "flex-col";
      const gapClass = GAP_CLASSES[props.gap ?? "md"];
      const alignClass = ALIGN_CLASSES[props.align ?? "stretch"];
      const wrapClass = props.wrap ? "flex-wrap" : "";

      return (
        <div className={`flex min-w-0 ${directionClass} ${gapClass} ${alignClass} ${wrapClass}`}>
          {children}
        </div>
      );
    },
    Grid: ({ props, children }) => {
      const colClass = GRID_COL_CLASSES[props.columns ?? 2];
      const gapClass = GAP_CLASSES[props.gap ?? "md"];

      return <div className={`grid min-w-0 ${colClass} ${gapClass}`}>{children}</div>;
    },
    Heading: ({ props }) => {
      switch (props.level ?? 2) {
        case 1:
          return <h1 className="text-lg font-semibold tracking-tight">{props.text}</h1>;
        case 2:
          return <h2 className="text-base font-semibold tracking-tight">{props.text}</h2>;
        case 3:
          return <h3 className="text-sm font-semibold">{props.text}</h3>;
        case 4:
          return <h4 className="text-xs font-semibold uppercase tracking-wide">{props.text}</h4>;
      }
    },
    Text: ({ props }) => {
      const toneClass =
        props.tone === "muted"
          ? "text-muted-foreground"
          : props.tone === "destructive"
            ? "text-destructive"
            : "text-foreground";
      const sizeClass =
        props.size === "xs" ? "text-xs" : props.size === "base" ? "text-base" : "text-sm";

      return <p className={`leading-relaxed ${toneClass} ${sizeClass}`}>{props.text}</p>;
    },
    Separator: ({ props }) => <Separator orientation={props.orientation ?? "horizontal"} />,
    Metric: ({ props }) => {
      const TrendIcon =
        props.trend === "up"
          ? ArrowUpRightIcon
          : props.trend === "down"
            ? ArrowDownRightIcon
            : props.trend === "neutral"
              ? MinusIcon
              : null;
      const trendClass =
        props.trend === "up"
          ? "text-emerald-600 dark:text-emerald-400"
          : props.trend === "down"
            ? "text-destructive"
            : "text-muted-foreground";

      return (
        <Card size="sm">
          <CardHeader>
            <CardDescription>{props.label}</CardDescription>
            <div className="flex items-baseline gap-1.5">
              <span className="text-2xl font-semibold tracking-tight tabular-nums">
                {props.value}
              </span>
              {TrendIcon !== null && <TrendIcon className={`size-4 shrink-0 ${trendClass}`} />}
            </div>
            {props.description !== undefined && (
              <p className="text-xs text-muted-foreground">{props.description}</p>
            )}
          </CardHeader>
        </Card>
      );
    },
    Card: ({ props, children }) => (
      <Card size={props.size ?? "default"}>
        {(props.title !== undefined || props.description !== undefined) && (
          <CardHeader>
            {props.title !== undefined && <CardTitle>{props.title}</CardTitle>}
            {props.description !== undefined && (
              <CardDescription>{props.description}</CardDescription>
            )}
          </CardHeader>
        )}
        <CardContent className="space-y-3">{children}</CardContent>
      </Card>
    ),
    Table: ({ props }) => (
      <Table>
        {props.caption !== undefined && <TableCaption>{props.caption}</TableCaption>}
        <TableHeader>
          <TableRow>
            {props.columns.map((column) => (
              <TableHead key={column.key} className={CELL_ALIGN_CLASSES[column.align ?? "left"]}>
                {column.label}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {props.rows.map((row, rowIndex) => (
            <TableRow key={rowIndex}>
              {props.columns.map((column) => (
                <TableCell key={column.key} className={CELL_ALIGN_CLASSES[column.align ?? "left"]}>
                  {formatCellValue(row[column.key])}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    ),
    Chart: ({ props }) => {
      const config: ChartConfig = {};

      props.series.forEach((entry, index) => {
        config[entry.key] = {
          label: entry.label,
          color: chartColorAt(index, entry.color),
        };
      });

      const height = props.height ?? 240;
      const showLegend = props.showLegend ?? props.series.length > 1;
      const primarySeries = props.series[0];

      const chartBody = (() => {
        switch (props.kind) {
          case "bar":
            return (
              <BarChart data={props.data}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey={props.xKey} tickLine={false} axisLine={false} tickMargin={8} />
                <YAxis tickLine={false} axisLine={false} width={40} />
                <ChartTooltip content={<ChartTooltipContent />} />
                {showLegend && <ChartLegend content={<ChartLegendContent />} />}
                {props.series.map((entry, index) => (
                  <Bar
                    key={entry.key}
                    dataKey={entry.key}
                    fill={chartColorAt(index, entry.color)}
                    radius={[4, 4, 0, 0]}
                  />
                ))}
              </BarChart>
            );
          case "line":
            return (
              <LineChart data={props.data}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey={props.xKey} tickLine={false} axisLine={false} tickMargin={8} />
                <YAxis tickLine={false} axisLine={false} width={40} />
                <ChartTooltip content={<ChartTooltipContent />} />
                {showLegend && <ChartLegend content={<ChartLegendContent />} />}
                {props.series.map((entry, index) => (
                  <Line
                    key={entry.key}
                    type="monotone"
                    dataKey={entry.key}
                    stroke={chartColorAt(index, entry.color)}
                    strokeWidth={2}
                    dot={false}
                  />
                ))}
              </LineChart>
            );
          case "area":
            return (
              <AreaChart data={props.data}>
                <CartesianGrid vertical={false} />
                <XAxis dataKey={props.xKey} tickLine={false} axisLine={false} tickMargin={8} />
                <YAxis tickLine={false} axisLine={false} width={40} />
                <ChartTooltip content={<ChartTooltipContent />} />
                {showLegend && <ChartLegend content={<ChartLegendContent />} />}
                {props.series.map((entry, index) => {
                  const color = chartColorAt(index, entry.color);

                  return (
                    <Area
                      key={entry.key}
                      type="monotone"
                      dataKey={entry.key}
                      stroke={color}
                      fill={color}
                      fillOpacity={0.2}
                      strokeWidth={2}
                    />
                  );
                })}
              </AreaChart>
            );
          case "pie":
            return (
              <PieChart>
                <ChartTooltip content={<ChartTooltipContent nameKey={props.xKey} />} />
                <Pie
                  data={props.data}
                  dataKey={primarySeries?.key ?? "value"}
                  nameKey={props.xKey}
                  innerRadius="45%"
                  outerRadius="80%"
                  paddingAngle={2}
                >
                  {props.data.map((_datum, index) => (
                    <Cell key={index} fill={chartColorAt(index)} />
                  ))}
                </Pie>
              </PieChart>
            );
        }
      })();

      return (
        <div className="space-y-2">
          {(props.title !== undefined || props.description !== undefined) && (
            <div>
              {props.title !== undefined && (
                <div className="text-sm font-medium">{props.title}</div>
              )}
              {props.description !== undefined && (
                <div className="text-xs text-muted-foreground">{props.description}</div>
              )}
            </div>
          )}
          <ChartContainer
            config={config}
            className="aspect-auto w-full"
            style={{ height: `${height}px` }}
          >
            {chartBody}
          </ChartContainer>
        </div>
      );
    },
    Tabs: ({ props, children }) => (
      <Tabs defaultValue={props.defaultValue ?? props.items[0]?.value}>
        <TabsList variant={props.variant ?? "default"}>
          {props.items.map((item) => (
            <TabsTrigger key={item.value} value={item.value}>
              {item.label}
            </TabsTrigger>
          ))}
        </TabsList>
        {children}
      </Tabs>
    ),
    TabPanel: ({ props, children }) => (
      <TabsContent value={props.value} className="pt-2">
        {children}
      </TabsContent>
    ),
    Badge: ({ props }) => <Badge variant={props.variant ?? "default"}>{props.label}</Badge>,
    Alert: ({ props, children }) => (
      <Alert variant={props.variant ?? "default"}>
        <AlertCircleIcon className="size-4" />
        <AlertTitle>{props.title}</AlertTitle>
        {props.description !== undefined && (
          <AlertDescription>{props.description}</AlertDescription>
        )}
        {children}
      </Alert>
    ),
    Accordion: ({ props }) => (
      <Accordion multiple={props.multiple ?? false}>
        {props.items.map((item) => (
          <AccordionItem key={item.value} value={item.value}>
            <AccordionTrigger>{item.title}</AccordionTrigger>
            <AccordionContent>
              <p className="text-sm text-muted-foreground">{item.content}</p>
            </AccordionContent>
          </AccordionItem>
        ))}
      </Accordion>
    ),
    Progress: ({ props }) => (
      <Progress value={props.value} max={props.max ?? 100}>
        {props.label !== undefined && <ProgressLabel>{props.label}</ProgressLabel>}
        {props.showValue !== false && <ProgressValue />}
      </Progress>
    ),
  },
});

interface ErrorBoundaryState {
  error: Error | null;
}

class GenerativeUiErrorBoundary extends Component<{ children: ReactNode }, ErrorBoundaryState> {
  override state: ErrorBoundaryState = { error: null };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return { error };
  }

  override render() {
    if (this.state.error !== null) {
      return (
        <Alert variant="destructive">
          <AlertCircleIcon className="size-4" />
          <AlertTitle>Failed to render UI</AlertTitle>
          <AlertDescription>{this.state.error.message}</AlertDescription>
        </Alert>
      );
    }

    return this.props.children;
  }
}

export function GenerativeUiView({ spec }: { spec: Spec }) {
  return (
    <GenerativeUiErrorBoundary>
      <JSONUIProvider registry={tetherboxUiRegistry} initialState={spec.state ?? {}}>
        <div className="min-w-0 space-y-3 text-foreground">
          <Renderer spec={spec} registry={tetherboxUiRegistry} />
        </div>
      </JSONUIProvider>
    </GenerativeUiErrorBoundary>
  );
}

export function GenerativeUiCard({
  title,
  spec,
  active,
  onOpenInPanel,
}: {
  title: string;
  spec: Spec;
  active: boolean;
  onOpenInPanel: () => void;
}) {
  return (
    <div
      className={`space-y-3 rounded-xl border bg-card p-3.5 text-card-foreground ${
        active ? "border-primary/50 ring-1 ring-primary/20" : "border-border"
      }`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="truncate text-xs font-medium text-muted-foreground">{title}</div>
        <Button
          variant="ghost"
          size="xs"
          onClick={onOpenInPanel}
          className="h-6 gap-1 px-2 text-xs text-muted-foreground"
        >
          <PanelRightOpenIcon className="size-3" />
          {active ? "In panel" : "Expand"}
        </Button>
      </div>
      <GenerativeUiView spec={spec} />
    </div>
  );
}
