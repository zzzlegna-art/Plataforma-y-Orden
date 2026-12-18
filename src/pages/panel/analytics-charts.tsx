import {
  Area,
  AreaChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { formatNumber } from "@/lib/format";
import type { buildDashboardMovementChartData } from "@/lib/dashboard-date-range";
import { MovementChartTooltip } from "./movement-chart-tooltip";

export const MovementAreaChart = ({ data: movementChartData }: { data: ReturnType<typeof buildDashboardMovementChartData> }) => (
  <ResponsiveContainer width="100%" height="100%" debounce={150}>
                <AreaChart data={movementChartData} margin={{ top: 12, right: 18, left: 2, bottom: 5 }}>
                  <defs>
                    <linearGradient id="movementEntriesPremiumFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--nx-movement-cyan)" stopOpacity={0.22} />
                      <stop offset="100%" stopColor="var(--nx-movement-cyan)" stopOpacity={0.035} />
                    </linearGradient>
                    <linearGradient id="movementAssignmentsPremiumFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--nx-movement-amber)" stopOpacity={0.08} />
                      <stop offset="100%" stopColor="var(--nx-movement-amber)" stopOpacity={0.035} />
                    </linearGradient>
                    <linearGradient id="movementExitsPremiumFill" x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor="var(--nx-movement-violet)" stopOpacity={0.14} />
                      <stop offset="100%" stopColor="var(--nx-movement-violet)" stopOpacity={0.035} />
                    </linearGradient>
                  </defs>
                  <CartesianGrid vertical={false} stroke="var(--nx-movement-grid)" strokeDasharray="3 7" />
                  <XAxis dataKey="label" interval={Math.max(0, Math.ceil(movementChartData.length / 8) - 1)}
                    tickLine={false} axisLine={false} tickMargin={13}
                    tick={{ fontSize: 11, fontWeight: 500, fill: "var(--nx-movement-muted)" }} />
                  <YAxis allowDecimals={false} width={56} tickLine={false} axisLine={false}
                    tickMargin={8} padding={{ top: 6, bottom: 9 }}
                    tick={{ fontSize: 11, fontWeight: 500, fill: "var(--nx-movement-muted)" }} />
                  <Tooltip content={<MovementChartTooltip />}
                    cursor={{ stroke: "var(--nx-movement-guide)", strokeWidth: 1, strokeDasharray: "4 6" }} />
                  {/* Las tres curvas mantienen el conjunto de datos y su semántica original. */}
                  <Area type="monotone" dataKey="asignaciones" name="Asignaciones"
                    stroke="var(--nx-movement-amber)" strokeWidth={3.6} strokeLinecap="round" strokeLinejoin="round"
                    dot={false} isAnimationActive={false}
                    fill="url(#movementAssignmentsPremiumFill)"
                    activeDot={{ r: 5, fill: "var(--nx-movement-amber)", stroke: "var(--nx-movement-ring)", strokeWidth: 3 }} />
                  <Area type="monotone" dataKey="entradas" name="Entradas"
                    stroke="var(--nx-movement-cyan)" strokeWidth={3} strokeLinecap="round" strokeLinejoin="round"
                    dot={false} isAnimationActive={false}
                    fill="url(#movementEntriesPremiumFill)"
                    activeDot={{ r: 5, fill: "var(--nx-movement-cyan)", stroke: "var(--nx-movement-ring)", strokeWidth: 3 }} />
                  <Area type="monotone" dataKey="salidas" name="Salidas"
                    stroke="var(--nx-movement-violet)" strokeWidth={2.75} strokeLinecap="round" strokeLinejoin="round"
                    dot={false} isAnimationActive={false}
                    fill="url(#movementExitsPremiumFill)"
                    activeDot={{ r: 5, fill: "var(--nx-movement-violet)", stroke: "var(--nx-movement-ring)", strokeWidth: 3 }} />
                </AreaChart>
              </ResponsiveContainer>
);

export const OperationsPieChart = ({ data: operationalChartData }: { data: { name: string; value: number; color: string }[] }) => (
  <ResponsiveContainer width="100%" height="100%" debounce={150}>
                <PieChart>
                  <Pie data={operationalChartData} dataKey="value" nameKey="name" cx="50%" cy="50%"
                    innerRadius="66%" outerRadius="87%" paddingAngle={2} stroke="none">
                    {operationalChartData.map((item) => <Cell key={item.name} fill={item.color} />)}
                  </Pie>
                  <Tooltip
                    contentStyle={{
                      borderRadius: 12,
                      border: "1px solid hsl(var(--border))",
                      background: "hsl(var(--popover))",
                      color: "hsl(var(--popover-foreground))",
                      fontSize: 12,
                    }}
                    itemStyle={{ color: "hsl(var(--popover-foreground))" }}
                    labelStyle={{ color: "hsl(var(--foreground))", fontWeight: 700 }}
                    formatter={(value, name) => [formatNumber(Number(value)), String(name)]}
                  />
                </PieChart>
              </ResponsiveContainer>
);
