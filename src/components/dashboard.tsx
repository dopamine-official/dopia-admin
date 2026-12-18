"use client";
// The admin dashboard menus. The operator reads it in Korean only,
// so its words are written here rather than in the bundles.
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import {
  useQuery,
  useQueryClient,
  type QueryClient,
} from "@tanstack/react-query";
import { z } from "zod";
import { api, ApiError, request } from "@/lib/api";

type Cell = string | number | boolean | null;
export type Row = Record<string, Cell>;
const metricSchema = z.object({
  rows: z.array(
    z.record(
      z.string(),
      z.union([z.string(), z.number(), z.boolean(), z.null()]),
    ),
  ),
});

export type Trace = {
  uid: string;
  page: number;
  chatPage: number;
  character: string;
};
export const noTrace: Trace = { uid: "", page: 1, chatPage: 1, character: "" };

const Dash = createContext<{ lost: () => void }>({ lost: () => {} });
// Set while the refresh button reads again, so those reads skip the server's 5 minutes.
let forceRefresh = false;

function useMetric(
  metric: string,
  params: Record<string, string | number> = {},
  enabled = true,
) {
  const { lost } = useContext(Dash);
  const result = useQuery({
    queryKey: ["admin_metric", metric, params],
    queryFn: ({ signal }) => {
      const search = new URLSearchParams(
        Object.entries(params).map(([key, value]) => [key, String(value)]),
      );
      if (forceRefresh) search.set("refresh", "true");
      return api(`/admin/dashboard/${metric}?${search}`, metricSchema, {
        signal,
      });
    },
    staleTime: 5 * 60_000,
    retry: false,
    enabled,
  });
  const gone = result.error instanceof ApiError && result.error.status === 404;
  useEffect(() => {
    if (gone) lost();
  }, [gone, lost]);
  return result;
}

/** The refresh button: every metric on screen, read again now. */
export async function refreshDashboard(client: QueryClient) {
  forceRefresh = true;
  try {
    await client.refetchQueries({ queryKey: ["admin_metric"], type: "active" });
  } finally {
    forceRefresh = false;
  }
}

const KRW_PER_USD = 1350;
const blank = (v: Cell | undefined) => v == null || v === "";
const num = (v: Cell | undefined) =>
  blank(v)
    ? "—"
    : Number(v).toLocaleString("ko-KR", { maximumFractionDigits: 1 });
const usd = (v: Cell | undefined) =>
  blank(v)
    ? "—"
    : Number(v).toLocaleString("ko-KR", { maximumFractionDigits: 4 });
const krw = (v: Cell | undefined) => {
  if (blank(v)) return "—";
  const n = Number(v) * KRW_PER_USD;
  return n.toLocaleString("ko-KR", { maximumFractionDigits: n < 100 ? 1 : 0 });
};
const text = (v: Cell | undefined) => (blank(v) ? "—" : String(v));

function Message({ children }: { children: ReactNode }) {
  return <p className="admin_msg">{children}</p>;
}
function Status({
  result,
  empty,
}: {
  result: { isPending: boolean; isError: boolean };
  empty: string;
}) {
  return (
    <Message>
      {result.isPending
        ? "불러오는 중…"
        : result.isError
          ? "불러오지 못했습니다."
          : empty}
    </Message>
  );
}

export function Dashboard({
  menu,
  lost,
  trace,
  setTrace,
  traceUser,
}: {
  menu: string;
  lost: () => void;
  trace: Trace;
  setTrace: (trace: Trace) => void;
  traceUser: (uid: string) => void;
}) {
  return (
    <Dash.Provider value={{ lost }}>
      {menu === "performance" ? (
        <Performance />
      ) : menu === "cost" ? (
        <Cost />
      ) : menu === "incidents" ? (
        <Incidents />
      ) : menu === "users" ? (
        <Users trace={trace} setTrace={setTrace} />
      ) : menu === "feedback" ? (
        <Feedback traceUser={traceUser} />
      ) : (
        <Paths />
      )}
    </Dash.Provider>
  );
}

function saved(key: string, fallback: string) {
  try {
    return localStorage.getItem(key) ?? fallback;
  } catch {
    return fallback;
  }
}
export function usePersisted(key: string, fallback: string) {
  const [value, setValue] = useState(() => saved(key, fallback));
  const set = (next: string) => {
    setValue(next);
    try {
      localStorage.setItem(key, next);
    } catch {}
  };
  return [value, set] as const;
}

function Tabs({
  name,
  label,
  tabs,
}: {
  name: string;
  label: string;
  tabs: { id: string; label: string; body: ReactNode }[];
}) {
  const [picked, pick] = usePersisted(`admin_tab_${name}`, tabs[0].id);
  const current = tabs.find((tab) => tab.id === picked) ?? tabs[0];
  return (
    <>
      <div className="admin_tabs" role="tablist" aria-label={label}>
        {tabs.map((tab) => (
          <button
            key={tab.id}
            role="tab"
            aria-selected={tab === current}
            onClick={() => pick(tab.id)}
          >
            {tab.label}
          </button>
        ))}
      </div>
      <div role="tabpanel" className="admin_stack">
        {current.body}
      </div>
    </>
  );
}

function Card({
  label,
  metric,
  pick = (rows) => rows[0],
  children,
}: {
  label: ReactNode | ((row?: Row) => ReactNode);
  metric: string;
  pick?: (rows: Row[]) => Row | undefined;
  children: (row?: Row) => ReactNode;
}) {
  const result = useMetric(metric);
  const row = result.data ? pick(result.data.rows) : undefined;
  return (
    <div className="admin_card">
      <p className="admin_card_label">
        {typeof label === "function" ? label(row) : label}
      </p>
      {result.isError ? <Message>불러오지 못했습니다.</Message> : children(row)}
    </div>
  );
}
function Big({ value, unit }: { value: string; unit?: string }) {
  return (
    <p className="admin_big">
      {value}
      {unit && <span>{unit}</span>}
    </p>
  );
}
function Sub({ children }: { children: ReactNode }) {
  return <p className="admin_sub">{children}</p>;
}
function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="admin_card">
      <h3>{title}</h3>
      {children}
    </section>
  );
}

const COLORS = ["#00ac72", "#6ea8fe", "#f0b45a"];
function niceMax(max: number) {
  if (!(max > 0)) return 1;
  const exp = 10 ** Math.floor(Math.log10(max));
  const f = max / exp;
  return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 5 ? 5 : 10) * exp;
}
/** Days on x, values on y: bars for one series, lines for several. */
function Chart({
  metric,
  label,
  series,
  unit = "",
  lines = false,
}: {
  metric: string;
  label: string;
  series: { field: string; name?: string }[];
  unit?: string;
  lines?: boolean;
}) {
  const result = useMetric(metric);
  const rows = [...(result.data?.rows ?? [])].sort((a, b) =>
    String(a.day).localeCompare(String(b.day)),
  );
  return (
    <>
      {lines && series.length > 1 && (
        <div className="admin_legend">
          {series.map((s, i) => (
            <span key={s.field}>
              <i style={{ background: COLORS[i] }} />
              {s.name}
            </span>
          ))}
        </div>
      )}
      {result.isSuccess && rows.length ? (
        <Plot
          rows={rows}
          label={label}
          series={series}
          unit={unit}
          lines={lines}
        />
      ) : (
        <Status result={result} empty="이 기간에 기록이 없습니다." />
      )}
    </>
  );
}
function Plot({
  rows,
  label,
  series,
  unit,
  lines,
}: {
  rows: Row[];
  label: string;
  series: { field: string; name?: string }[];
  unit: string;
  lines: boolean;
}) {
  const [W, H, left, top] = [800, 290, 52, 20];
  const [right, bottom] = [W - 12, H - 52];
  const value = (row: Row, field: string) => Number(row[field]) || 0;
  const values = rows.flatMap((row) => series.map((s) => value(row, s.field)));
  const peak = Math.max(...values);
  // Counts get whole-number ticks: the top is 4 nice whole steps, never 0.5 people.
  const max = values.every(Number.isInteger)
    ? 4 * niceMax(Math.ceil(peak / 4))
    : niceMax(peak);
  const y = (v: number) => bottom - (v / max) * (bottom - top);
  const n = rows.length;
  const band = (right - left) / n;
  const x = (i: number) =>
    lines
      ? left + 16 + ((right - left - 20) * i) / Math.max(1, n - 1)
      : left + band * i + band / 2;
  const bar = Math.min(band * 0.75, 48);
  const md = (row: Row) => {
    const [, m, d] = String(row.day).split("-");
    return `${m}/${d}`;
  };
  // The day nearest the pointer gets a guide line and a box with its values.
  const [hover, setHover] = useState<number | null>(null);
  const point = (event: React.MouseEvent<SVGSVGElement>) => {
    const box = event.currentTarget.getBoundingClientRect();
    const px = ((event.clientX - box.left) / box.width) * W;
    const i = lines
      ? Math.round(
          ((px - left - 16) * Math.max(1, n - 1)) / (right - left - 20),
        )
      : Math.floor((px - left) / band);
    setHover(Math.min(n - 1, Math.max(0, i)));
  };
  const tip = hover === null ? null : rows[hover];
  const tipLines = tip
    ? series.map(
        (s) =>
          `${s.name ? s.name + " " : ""}${num(value(tip, s.field))}${unit}`,
      )
    : [];
  const tipW = 24 + 8 * Math.max(5, ...tipLines.map((l) => l.length));
  const tipX =
    hover === null
      ? 0
      : x(hover) + 12 + tipW > right
        ? x(hover) - 12 - tipW
        : x(hover) + 12;
  return (
    <svg
      className="admin_chart"
      viewBox={`0 0 ${W} ${H}`}
      role="img"
      aria-label={label}
      onMouseMove={point}
      onMouseLeave={() => setHover(null)}
    >
      {[0, 1, 2, 3, 4].map((k) => (
        <g key={k}>
          <line
            x1={left}
            x2={right}
            y1={y((max * k) / 4)}
            y2={y((max * k) / 4)}
          />
          <text x={left - 8} y={y((max * k) / 4) + 4} textAnchor="end">
            {num((max * k) / 4)}
          </text>
        </g>
      ))}
      {rows.map((row, i) => (
        <text
          key={i}
          className="admin_day"
          x={x(i)}
          y={bottom + 14}
          textAnchor="end"
          transform={`rotate(-45 ${x(i)} ${bottom + 14})`}
        >
          {md(row)}
        </text>
      ))}
      {lines
        ? series.map((s, k) => (
            <g key={s.field} style={{ color: COLORS[k] }}>
              <path
                fill="none"
                stroke="currentColor"
                strokeWidth={2}
                d={rows
                  .map(
                    (row, i) =>
                      `${i ? "L" : "M"}${x(i)},${y(value(row, s.field))}`,
                  )
                  .join("")}
              />
              {tip && (
                <circle
                  cx={x(hover!)}
                  cy={y(value(tip, s.field))}
                  r={4}
                  fill="currentColor"
                />
              )}
            </g>
          ))
        : rows.map((row, i) => {
            const v = value(row, series[0].field);
            return (
              <g key={i}>
                <rect
                  x={x(i) - bar / 2}
                  width={bar}
                  y={y(v)}
                  height={Math.max(0, bottom - y(v))}
                  rx={2}
                  fill={COLORS[0]}
                />
                {v !== 0 && (
                  <text
                    className="admin_val"
                    x={x(i)}
                    y={y(v) - 6}
                    textAnchor="middle"
                  >
                    {num(v)}
                  </text>
                )}
              </g>
            );
          })}
      {tip && (
        <g className="admin_tip" pointerEvents="none">
          <line x1={x(hover!)} x2={x(hover!)} y1={top} y2={bottom} />
          <rect
            x={tipX}
            y={top}
            width={tipW}
            height={28 + 20 * tipLines.length}
            rx={6}
          />
          <text x={tipX + 12} y={top + 20}>
            {md(tip)}
          </text>
          {tipLines.map((l, k) => (
            <text
              key={k}
              className="admin_val"
              x={tipX + 12}
              y={top + 42 + 20 * k}
            >
              {l}
            </text>
          ))}
        </g>
      )}
    </svg>
  );
}

type Column = {
  label: string;
  field?: string;
  right?: boolean;
  show?: (row: Row) => ReactNode;
};
function Table({
  metric,
  params,
  columns,
  empty = "이 기간에 기록이 없습니다.",
  arrange = (rows) => rows,
}: {
  metric: string;
  params?: Record<string, string | number>;
  columns: Column[];
  empty?: string;
  arrange?: (rows: Row[]) => Row[];
}) {
  const result = useMetric(metric, params);
  return (
    <Grid
      result={result}
      rows={arrange(result.data?.rows ?? [])}
      columns={columns}
      empty={empty}
    />
  );
}
function Grid({
  result,
  rows,
  columns,
  empty,
  onRow,
  selected,
}: {
  result: { isPending: boolean; isError: boolean; isSuccess: boolean };
  rows: Row[];
  columns: Column[];
  empty: string;
  onRow?: (row: Row) => void;
  selected?: (row: Row) => boolean;
}) {
  return (
    <div className="admin_scroll">
      <table className="admin_table">
        <thead>
          <tr>
            {columns.map((c) => (
              <th key={c.label} className={c.right ? "right" : undefined}>
                {c.label}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {result.isSuccess && rows.length ? (
            rows.map((row, i) => (
              <tr
                key={i}
                className={
                  onRow ? (selected?.(row) ? "link picked" : "link") : undefined
                }
                tabIndex={onRow ? 0 : undefined}
                onClick={onRow && (() => onRow(row))}
                onKeyDown={
                  onRow && ((event) => event.key === "Enter" && onRow(row))
                }
              >
                {columns.map((c) => (
                  <td key={c.label} className={c.right ? "right" : undefined}>
                    {c.show
                      ? c.show(row)
                      : typeof row[c.field!] === "number"
                        ? num(row[c.field!])
                        : text(row[c.field!])}
                  </td>
                ))}
              </tr>
            ))
          ) : (
            <tr>
              <td colSpan={columns.length}>
                <Status result={result} empty={empty} />
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

function Performance() {
  const people = (field: string, label: string) => (
    <Card label={label} metric="summary">
      {(r) => <Big value={num(r?.[field])} unit="명" />}
    </Card>
  );
  const retention = (metric: string, prefix: string) => (
    <Table
      metric={metric}
      empty="—"
      arrange={(rows) => [...rows].sort((a, b) => Number(a.n) - Number(b.n))}
      columns={[
        { label: "시점", show: (r) => `${prefix}${r.n}` },
        { label: "재방문율(%)", field: "rate_pct" },
        { label: "재방문", field: "returned" },
        { label: "대상", field: "eligible" },
      ]}
    />
  );
  return (
    <>
      <div className="admin_cards">
        {people("dau", "일간 활성 사용자 (어제)")}
        {people("wau", "주간 활성 사용자 (최근 7일)")}
        {people("mau", "월간 활성 사용자 (최근 30일)")}
        <Card label="고착도 (어제 DAU ÷ MAU)" metric="summary">
          {(r) => <Big value={num(r?.stickiness_pct)} unit="%" />}
        </Card>
        <Card label="활성화율 (최근 30일 가입자)" metric="activation">
          {(r) => (
            <>
              <Big value={num(r?.rate_pct)} unit="%" />
              <Sub>
                가입 {num(r?.signups)}명 중 {num(r?.activated)}명
              </Sub>
            </>
          )}
        </Card>
        <Card label="인당 채팅 턴 (최근 30일)" metric="summary">
          {(r) => (
            <>
              <Big value={num(r?.turns_per_chatter)} unit="턴" />
              <Sub>채팅한 사용자 {num(r?.chatters)}명</Sub>
            </>
          )}
        </Card>
      </div>
      <Section title="일별 활성 사용자 (최근 30일)">
        <Chart
          metric="daily"
          lines
          unit="명"
          label="최근 30일 동안의 일별 활성 사용자 수 선 차트"
          series={[{ field: "chatters", name: "채팅한 사용자" }]}
        />
      </Section>
      <Section title="일별 신규 가입 (최근 30일)">
        <Chart
          metric="daily"
          unit="명"
          label="최근 30일 동안의 일별 신규 가입자 수 막대 차트"
          series={[{ field: "new_members" }]}
        />
      </Section>
      <div className="admin_two">
        <Section title="일간 리텐션 (D1~D7)">
          {retention("retention_daily", "D")}
        </Section>
        <Section title="주간 리텐션 (W1~W7)">
          {retention("retention_weekly", "W")}
        </Section>
      </div>
    </>
  );
}

function Money({ v }: { v: Cell | undefined }) {
  return (
    <>
      <Big value={usd(v)} unit="USD" />
      <Sub>{krw(v)}원</Sub>
    </>
  );
}
function Cost() {
  return (
    <Tabs
      name="cost"
      label="비용 지표 분야"
      tabs={[
        {
          id: "ai",
          label: "AI",
          body: (
            <>
              <div className="admin_cards">
                <Card label="AI 비용" metric="ai_summary">
                  {(r) => <Money v={r?.cost_usd} />}
                </Card>
                <Card label="턴당 비용" metric="ai_summary">
                  {(r) => (
                    <>
                      <Money v={r?.cost_per_turn_usd} />
                      <Sub>턴 {num(r?.turns)}개</Sub>
                    </>
                  )}
                </Card>
                <Card label="사용자당 비용" metric="ai_summary">
                  {(r) => (
                    <>
                      <Money v={r?.cost_per_user_usd} />
                      <Sub>사용자 {num(r?.users)}명</Sub>
                    </>
                  )}
                </Card>
                <Card label="AI 호출" metric="ai_summary">
                  {(r) => (
                    <>
                      <Big value={num(r?.calls)} unit="회" />
                      <Sub>오류 {num(r?.errors)}회</Sub>
                    </>
                  )}
                </Card>
                <Card label="입력 토큰" metric="ai_summary">
                  {(r) => <Big value={num(r?.input_tokens)} />}
                </Card>
                <Card label="출력 토큰" metric="ai_summary">
                  {(r) => <Big value={num(r?.output_tokens)} />}
                </Card>
              </div>
              <Section title="일별 AI 토큰 (입력 + 출력)">
                <Chart
                  metric="ai_daily"
                  unit="토큰"
                  label="최근 30일 동안의 일별 AI 토큰 사용량 막대 차트"
                  series={[{ field: "tokens" }]}
                />
              </Section>
              <Section title="모델별 사용량과 비용">
                <Table
                  metric="ai_by_model"
                  empty="이 기간에 AI 호출 기록이 없습니다."
                  columns={[
                    { label: "모델", field: "model" },
                    { label: "제공사", field: "provider" },
                    { label: "호출", field: "calls", right: true },
                    { label: "입력 토큰", field: "input_tokens", right: true },
                    { label: "출력 토큰", field: "output_tokens", right: true },
                    {
                      label: "비용(USD)",
                      right: true,
                      show: (r) => usd(r.cost_usd),
                    },
                    {
                      label: "비용(원)",
                      right: true,
                      show: (r) => krw(r.cost_usd),
                    },
                  ]}
                />
              </Section>
            </>
          ),
        },
        {
          id: "backend",
          label: "백엔드",
          body: (
            <>
              <div className="admin_cards">
                <Card
                  label={(r) => `GCP 비용 (${text(r?.id)})`}
                  metric="gcp_cost"
                  pick={(rows) =>
                    [...rows]
                      .sort((a, b) => String(a.id).localeCompare(String(b.id)))
                      .pop()
                  }
                >
                  {(r) => <Money v={r?.usd} />}
                </Card>
              </div>
              <Section title="월별 GCP 비용">
                <Table
                  metric="gcp_cost"
                  arrange={(rows) =>
                    [...rows].sort((a, b) =>
                      String(b.id).localeCompare(String(a.id)),
                    )
                  }
                  columns={[
                    { label: "월", field: "id" },
                    {
                      label: "비용(USD)",
                      right: true,
                      show: (r) => usd(r.usd),
                    },
                    { label: "비용(원)", right: true, show: (r) => krw(r.usd) },
                    {
                      label: "크레딧(USD)",
                      right: true,
                      show: (r) => usd(r.credit_usd),
                    },
                  ]}
                />
              </Section>
            </>
          ),
        },
        {
          id: "events",
          label: "이벤트",
          body: (
            <>
              <div className="admin_cards">
                <Card
                  label="PostHog 청구액 (최근 30일)"
                  metric="ph_spend"
                  pick={(rows) => ({
                    total_usd:
                      Math.round(
                        rows.reduce(
                          (sum, r) => sum + Number(r.total_usd || 0),
                          0,
                        ) * 100,
                      ) / 100,
                  })}
                >
                  {(r) => <Money v={r?.total_usd} />}
                </Card>
              </div>
              <Section title="일별 수집 이벤트 수">
                <Chart
                  metric="ph_events_daily"
                  unit="건"
                  label="최근 30일 동안 PostHog가 수집한 일별 이벤트 수 막대 차트"
                  series={[{ field: "events" }]}
                />
              </Section>
              <Section title="PostHog 사용량 항목 (최근 30일 합계)">
                <Table
                  metric="ph_usage"
                  empty="이 기간에 사용량이 없습니다."
                  arrange={(rows) =>
                    rows
                      .filter((r) => Number(r.total) > 0)
                      .sort((a, b) => Number(b.total) - Number(a.total))
                  }
                  columns={[
                    { label: "항목", field: "label" },
                    { label: "사용량", field: "total", right: true },
                  ]}
                />
              </Section>
            </>
          ),
        },
      ]}
    />
  );
}

function Incidents() {
  const count = (
    label: string,
    field: string,
    unit = "건",
    sub?: (r?: Row) => ReactNode,
  ) => (
    <Card label={label} metric="inc_summary">
      {(r) => (
        <>
          <Big value={num(r?.[field])} unit={unit} />
          {sub?.(r)}
        </>
      )}
    </Card>
  );
  const last24 = (field: string) =>
    function Last24(r?: Row) {
      return <Sub>최근 24시간 {num(r?.[field])}건</Sub>;
    };
  const turnFail = (label: string) =>
    count(label, "turn_fail_pct", "%", (r) => (
      <Sub>
        실패 {num(r?.turns_failed)}건 · 완료 {num(r?.turns_done)}건
      </Sub>
    ));
  const loginFail = (label: string) =>
    count(label, "login_fail_pct", "%", (r) => (
      <Sub>
        실패 {num(r?.logins_failed)}건 · 성공 {num(r?.logins_ok)}건
      </Sub>
    ));
  const kinds = (metric: string, what: string, stage = true) => (
    <Table
      metric={metric}
      empty={`이 기간에 ${what} 실패 기록이 없습니다.`}
      columns={[
        { label: "종류", field: "label" },
        ...(stage ? [{ label: "단계", field: "stage" }] : []),
        { label: "원인 코드", field: "why" },
        { label: "건수", field: "fails", right: true },
        { label: "사용자", field: "users", right: true },
        { label: "마지막 발생", field: "last_at", right: true },
      ]}
    />
  );
  const daily = (field: string, what: string) => (
    <Section title={`일별 ${what} 실패`}>
      <Chart
        metric="inc_daily"
        unit="건"
        label={`최근 30일 동안의 일별 ${what} 실패 건수 막대 차트`}
        series={[{ field }]}
      />
    </Section>
  );
  return (
    <Tabs
      name="incidents"
      label="장애 지표 분야"
      tabs={[
        {
          id: "all",
          label: "공통",
          body: (
            <div className="admin_cards">
              {count("웹 · 실패", "web_fails", "건", last24("web_fails_24h"))}
              {turnFail("백엔드 · 채팅 턴 실패율")}
              {loginFail("백엔드 · 로그인 실패율")}
              {count(
                "백엔드 · 실패",
                "server_fails",
                "건",
                last24("server_fails_24h"),
              )}
            </div>
          ),
        },
        {
          id: "web",
          label: "웹",
          body: (
            <>
              <div className="admin_cards">
                {count("웹 실패", "web_fails", "건", last24("web_fails_24h"))}
                {count("실패를 겪은 사용자", "web_fail_users", "명")}
                {count("오류 화면 노출", "error_screens", "회")}
                {count("404 화면 노출", "not_found", "회")}
              </div>
              {daily("web", "웹")}
              <Section title="웹 실패 종류">
                {kinds("inc_web", "웹", false)}
              </Section>
            </>
          ),
        },
        {
          id: "server",
          label: "백엔드",
          body: (
            <>
              <div className="admin_cards">
                {turnFail("채팅 턴 실패율")}
                {loginFail("로그인 실패율")}
                {count(
                  "백엔드 실패",
                  "server_fails",
                  "건",
                  last24("server_fails_24h"),
                )}
                {count("계정 통합 실패", "merge_failed")}
                {count("채팅 턴 거절", "turns_rejected")}
                {count("백엔드 예외", "server_exceptions")}
              </div>
              {daily("server", "백엔드")}
              <Section title="백엔드 실패 종류">
                {kinds("inc_server", "백엔드")}
              </Section>
            </>
          ),
        },
        {
          id: "ai",
          label: "AI 서버",
          body: (
            <>
              <div className="admin_cards">
                {count("답변을 못 받은 턴", "ai_unavailable_turns")}
                {count("서버 오류", "ai_exceptions")}
                {count("턴 생성 시간 p95", "gen_p95_s", "초")}
                {count("첫 글자까지 p95", "ttft_p95_s", "초")}
              </div>
              {daily("ai_server", "AI 서버")}
              <Section title="AI 서버 실패 종류">
                {kinds("inc_ai_server", "AI 서버")}
              </Section>
            </>
          ),
        },
        {
          id: "api",
          label: "AI API",
          body: (
            <>
              {daily("ai_api", "AI API")}
              <Section title="모델별 오류율">
                <Table
                  metric="inc_ai"
                  empty="이 기간에 AI 호출 기록이 없습니다."
                  columns={[
                    { label: "모델", field: "model" },
                    { label: "제공사", field: "provider" },
                    { label: "호출", field: "calls", right: true },
                    { label: "오류", field: "errors", right: true },
                    { label: "오류율(%)", field: "error_pct", right: true },
                    {
                      label: "응답 시간 중간값(초)",
                      field: "p50_s",
                      right: true,
                    },
                    { label: "응답 시간 p95(초)", field: "p95_s", right: true },
                    {
                      label: "첫 글자까지 p95(초)",
                      field: "ttft_p95_s",
                      right: true,
                    },
                  ]}
                />
              </Section>
            </>
          ),
        },
      ]}
    />
  );
}

/** A funnel's steps: share of the first step left, and the drop between steps. */
function Steps({
  metric,
  names,
  more,
}: {
  metric: string;
  names: string[];
  more?: { after: number; body: ReactNode };
}) {
  const result = useMetric(metric);
  const [open, setOpen] = useState(false);
  const at = (step: number, field: string) =>
    result.data?.rows.find((r) => Number(r.step) === step)?.[field];
  if (result.isError) return <Message>불러오지 못했습니다.</Message>;
  return (
    <>
      <div className="admin_steps">
        {names.map((name, i) => (
          <div key={name} className="admin_step_wrap">
            {i > 0 && (
              <div className="admin_step_col">
                <div className="admin_arrow" aria-hidden="true" />
                <span className="admin_drop">
                  -{num(at(i + 1, "drop_pp"))}%
                </span>
                {more?.after === i && (
                  <button
                    className="admin_more"
                    aria-expanded={open}
                    onClick={() => setOpen(!open)}
                  >
                    더보기
                  </button>
                )}
              </div>
            )}
            <div className="admin_step_col">
              <div className="admin_step">{name}</div>
              <span className="admin_step_pct">{num(at(i + 1, "pct"))}%</span>
              <span className="admin_sub">{num(at(i + 1, "users"))}명</span>
            </div>
          </div>
        ))}
      </div>
      {open && <div className="admin_detail">{more?.body}</div>}
    </>
  );
}

const SCREENS: Record<string, [string, string]> = {
  home_viewed: ["메인", "screen"],
  chat_room_viewed: ["채팅방", "screen"],
  me_viewed: ["마이페이지", "screen"],
  login_modal_viewed: ["로그인 창", "modal"],
  consent_modal_viewed: ["약관 동의 창", "modal"],
  adult_verification_viewed: ["성인 인증 창", "modal"],
  not_found_viewed: ["404 화면", "bad"],
  error_screen_viewed: ["오류 화면", "bad"],
};

function Paths() {
  const moves = useMetric("screen_moves");
  // CHAT web 4-1-8: views and exits per screen, from the moves within a visit.
  const byScreen = (moves.data?.rows ?? []).reduce<
    Record<string, { views: number; exits: number }>
  >((all, m) => {
    if (m.from_screen === "start") return all;
    const s = (all[String(m.from_screen)] ??= { views: 0, exits: 0 });
    s.views += Number(m.moves);
    if (m.to_screen === "exit") s.exits += Number(m.moves);
    return all;
  }, {});
  return (
    <>
      <Section title="채팅까지 가는 길">
        <Steps
          metric="funnel_chat"
          names={["메인", "채팅방", "메시지 전송", "답장 받음"]}
          more={{
            after: 1,
            body: (
              <>
                <p className="admin_detail_title">약관 동의 창</p>
                <Steps
                  metric="funnel_consent"
                  names={["창 열림", "항목 체크", "동의 누름"]}
                />
                <p className="admin_detail_title">성인 인증 창</p>
                <Steps metric="funnel_adult" names={["창 열림", "제출 누름"]} />
              </>
            ),
          }}
        />
      </Section>
      <Section title="로그인까지 가는 길">
        <Steps
          metric="funnel_login"
          names={["메인", "로그인 창", "로그인 완료"]}
          more={{
            after: 2,
            body: (
              <>
                <p className="admin_detail_title">로그인 창</p>
                <Steps
                  metric="funnel_login_modal"
                  names={["창 열림", "로그인 수단 누름", "로그인 완료"]}
                />
              </>
            ),
          }}
        />
      </Section>
      <Section title="화면별 이탈률">
        <Grid
          result={moves}
          rows={Object.entries(SCREENS).map(([screen, [name]]) => {
            const s = byScreen[screen];
            return {
              name,
              views: s?.views ?? null,
              exits: s?.exits ?? null,
              exit_pct: s?.views
                ? Math.round((s.exits / s.views) * 1000) / 10
                : null,
            };
          })}
          empty="—"
          columns={[
            { label: "화면", field: "name" },
            { label: "본 횟수", field: "views", right: true },
            { label: "이탈", field: "exits", right: true },
            { label: "이탈률(%)", field: "exit_pct", right: true },
          ]}
        />
      </Section>
    </>
  );
}

const UID = /^[A-Za-z0-9-]{1,64}$/;
const WEEK = ["일", "월", "화", "수", "목", "금", "토"];
const dayWords = (day: string) =>
  `${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일 (${WEEK[new Date(`${day}T00:00:00`).getDay()]})`;
const shortId = (v: Cell) =>
  v == null
    ? "—"
    : String(v).length > 13
      ? `${String(v).slice(0, 8)}…`
      : String(v);
const sourceWords = (v: Cell | undefined) =>
  blank(v) ? "—" : v === "$direct" ? "직접 방문" : String(v);
const regionNames = (() => {
  try {
    return new Intl.DisplayNames(["ko"], { type: "region" });
  } catch {
    return null;
  }
})();
const countryWords = (v: Cell | undefined) => {
  if (blank(v)) return "—";
  const code = String(v).toUpperCase();
  if (!/^[A-Z]{2}$/.test(code) || !regionNames) return String(v);
  try {
    return regionNames.of(code) ?? code;
  } catch {
    return code;
  }
};
const yes = (v: Cell | undefined) => v === true || v === 1 || v === "true";
const isFail = (event: string) =>
  /(_failed|_rejected)$/.test(event) || event === "$exception";

const feedbackSettingsSchema = z.object({
  enabled: z.boolean(),
  min_turns: z.number(),
  rollout_pct: z.number(),
});
const whole = (value: string, min: number, max: number) => {
  const n = Number(value);
  return /^\d+$/.test(value) && n >= min && n <= max ? n : null;
};

/** The exit feedback modal's switch, least turns and share of people. */
function FeedbackSettings() {
  const { lost } = useContext(Dash);
  const client = useQueryClient();
  const key = ["admin_exit_feedback"];
  const saved = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      api("/admin/exit-feedback", feedbackSettingsSchema, { signal }),
    retry: false,
  });
  const gone = saved.error instanceof ApiError && saved.error.status === 404;
  useEffect(() => {
    if (gone) lost();
  }, [gone, lost]);
  // What the operator typed; null while it still shows what is saved.
  const [draft, setDraft] = useState<{
    enabled: boolean;
    turns: string;
    pct: string;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  if (saved.isPending) return <Message>불러오는 중…</Message>;
  if (!saved.data) return <Message>불러오지 못했습니다.</Message>;
  const now = draft ?? {
    enabled: saved.data.enabled,
    turns: String(saved.data.min_turns),
    pct: String(saved.data.rollout_pct),
  };
  const turns = whole(now.turns, 1, 999);
  const pct = whole(now.pct, 0, 100);
  const same =
    now.enabled === saved.data.enabled &&
    turns === saved.data.min_turns &&
    pct === saved.data.rollout_pct;
  const save = async () => {
    setBusy(true);
    setFailed(false);
    try {
      await request("/admin/exit-feedback", {
        method: "PUT",
        body: JSON.stringify({
          enabled: now.enabled,
          min_turns: turns,
          rollout_pct: pct,
        }),
      });
      await client.invalidateQueries({ queryKey: key });
      setDraft(null);
    } catch (error) {
      if (error instanceof ApiError && error.status === 404) lost();
      else setFailed(true);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="admin_models admin_feedback_settings">
      <label>
        <input
          type="checkbox"
          role="switch"
          checked={now.enabled}
          onChange={(event) =>
            setDraft({ ...now, enabled: event.target.checked })
          }
        />
        피드백 모달 켜짐
      </label>
      <label>
        최소 턴 수
        <input
          type="number"
          min={1}
          max={999}
          value={now.turns}
          onChange={(event) => setDraft({ ...now, turns: event.target.value })}
        />
      </label>
      <label>
        표시 비율
        <input
          type="number"
          min={0}
          max={100}
          value={now.pct}
          onChange={(event) => setDraft({ ...now, pct: event.target.value })}
        />
        %
      </label>
      <button
        type="button"
        className="button primary"
        disabled={busy || same || turns === null || pct === null}
        onClick={save}
      >
        저장
      </button>
      {failed && <span role="alert">저장하지 못했습니다.</span>}
    </div>
  );
}

function Feedback({ traceUser }: { traceUser: (uid: string) => void }) {
  const list = useMetric("feedback_list");
  return (
    <>
      <Section title="피드백 설정">
        <FeedbackSettings />
      </Section>
      <div className="admin_cards">
        <Card label="평균 별점" metric="feedback_summary">
          {(r) => (
            <>
              <Big value={num(r?.avg_score)} unit="점" />
              <Sub>보낸 수 {num(r?.submitted)}개</Sub>
            </>
          )}
        </Card>
        <Card label="응답률 (보낸 수 ÷ 표시한 수)" metric="feedback_summary">
          {(r) => (
            <>
              <Big value={num(r?.rate_pct)} unit="%" />
              <Sub>표시 {num(r?.viewed)}회</Sub>
            </>
          )}
        </Card>
      </div>
      <Section title="피드백 (최근 30일, 최대 100개)">
        <Grid
          result={list}
          rows={list.data?.rows ?? []}
          empty="최근 30일 동안 받은 피드백이 없습니다."
          onRow={(row) => traceUser(String(row.account_id))}
          columns={[
            { label: "날짜", field: "ts" },
            { label: "계정 ID", show: (r) => shortId(r.account_id) },
            { label: "구글 ID", show: (r) => text(r.email) },
            { label: "캐릭터", field: "character_name" },
            { label: "턴 수", field: "turns", right: true },
            { label: "별점", field: "score", right: true },
            {
              label: "의견",
              show: (r) => (
                <span className="admin_wrap">{text(r.comment)}</span>
              ),
            },
          ]}
        />
      </Section>
    </>
  );
}

function Users({
  trace,
  setTrace,
}: {
  trace: Trace;
  setTrace: (trace: Trace) => void;
}) {
  const [input, setInput] = useState(trace.uid);
  const [bad, setBad] = useState(false);
  const pick = (uid: string) => {
    if (uid && !UID.test(uid)) return setBad(true);
    setBad(false);
    setTrace({ ...noTrace, uid });
  };
  const recent = useMetric("users_recent");
  return (
    <>
      <div className="admin_search">
        <input
          aria-label="사용자 account_id"
          placeholder="account_id 붙여넣기"
          maxLength={64}
          autoComplete="off"
          spellCheck={false}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          onKeyDown={(event) => event.key === "Enter" && pick(input.trim())}
        />
        <button className="button primary" onClick={() => pick(input.trim())}>
          조회
        </button>
        {trace.uid && (
          <button
            className="button"
            onClick={() => {
              setInput("");
              pick("");
            }}
          >
            선택 해제
          </button>
        )}
      </div>
      {bad && (
        <Message>account_id는 영문, 숫자, 하이픈만 입력할 수 있습니다.</Message>
      )}
      {trace.uid && <Person trace={trace} setTrace={setTrace} />}
      <Section title="최근 방문 사용자 (최근 7일, 최대 50명)">
        <Grid
          result={recent}
          rows={recent.data?.rows ?? []}
          empty="최근 7일 동안 방문한 사용자가 없습니다."
          onRow={(row) => {
            setInput(String(row.account_id));
            pick(String(row.pid));
          }}
          selected={(row) =>
            trace.uid === row.pid || trace.uid === row.account_id
          }
          columns={[
            { label: "계정 ID", show: (r) => shortId(r.account_id) },
            {
              label: "구분",
              show: (r) => (yes(r.is_member) ? "회원" : "게스트"),
            },
            { label: "구글 ID", show: (r) => text(r.email) },
            { label: "나라", show: (r) => countryWords(r.country) },
            {
              label: "유입",
              show: (r) =>
                r.utm_source ? String(r.utm_source) : sourceWords(r.referrer),
            },
            { label: "첫 기록", field: "first_seen" },
            { label: "마지막 기록", field: "last_seen" },
            { label: "이벤트", field: "events", right: true },
            { label: "채팅 턴", field: "turns", right: true },
          ]}
        />
      </Section>
    </>
  );
}

function Person({
  trace,
  setTrace,
}: {
  trace: Trace;
  setTrace: (trace: Trace) => void;
}) {
  const profile = useMetric("user_profile", { uid: trace.uid });
  const row = profile.data?.rows[0];
  const found = row && Number(row.events) > 0 ? row : undefined;
  const show = (field: string) =>
    !found
      ? "—"
      : field === "is_member"
        ? yes(found.is_member)
          ? "회원"
          : "게스트"
        : field === "referrer"
          ? sourceWords(found.referrer)
          : field === "country"
            ? countryWords(found.country)
            : typeof found[field] === "number"
              ? num(found[field])
              : text(found[field]);
  const facts: [string, string][] = [
    ["계정 ID", "account_id"],
    ["구분", "is_member"],
    ["구글 ID", "email"],
    ["나라", "country"],
    ["기기", "device"],
    ["첫 기록", "first_seen"],
    ["마지막 기록", "last_seen"],
    ["이벤트 수", "events"],
    ["완료한 채팅 턴", "turns"],
    ["실패한 채팅 턴", "failed_turns"],
  ];
  return (
    <section className="admin_card">
      <h3>선택한 사용자</h3>
      {profile.isError && <Message>불러오지 못했습니다.</Message>}
      {profile.isSuccess && !found && (
        <Message>이 ID의 기록을 최근 30일 안에서 찾지 못했습니다.</Message>
      )}
      <div className="admin_person">
        <table className="admin_table admin_facts">
          <tbody>
            {facts.map(([label, field]) => (
              <tr key={field}>
                <th scope="row">{label}</th>
                <td>{show(field)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <DayFlow uid={trace.uid} />
      </div>
      <details className="admin_fold">
        <summary>유입</summary>
        <dl className="admin_dl">
          {[
            ["유입 사이트", "referrer"],
            ["광고 소스", "utm_source"],
            ["광고 매체", "utm_medium"],
            ["광고 캠페인", "utm_campaign"],
            ["광고 위치", "utm_content"],
            ["광고 글", "utm_term"],
            ["첫 화면 경로", "landing_path"],
          ].map(([label, field]) => (
            <div key={field}>
              <dt>{label}</dt>
              <dd>{show(field)}</dd>
            </div>
          ))}
        </dl>
      </details>
      <details className="admin_fold">
        <summary>채팅 내역</summary>
        <Chats trace={trace} setTrace={setTrace} />
      </details>
      <details className="admin_fold" open>
        <summary>이벤트 기록</summary>
        <Timeline trace={trace} setTrace={setTrace} />
      </details>
    </section>
  );
}

function Pager({
  total,
  size,
  page,
  unit,
  go,
}: {
  total: number;
  size: number;
  page: number;
  unit: string;
  go: (page: number) => void;
}) {
  const pages = Math.ceil(total / size);
  if (pages <= 1 && page === 1) return null;
  const last = Math.max(pages, page);
  const shown = [
    ...new Set([1, last, ...[-2, -1, 0, 1, 2].map((d) => page + d)]),
  ]
    .filter((n) => n >= 1 && n <= last)
    .sort((a, b) => a - b);
  return (
    <nav
      className="admin_pager"
      aria-label={`${unit === "턴" ? "채팅 내역" : "이벤트 기록"} 페이지`}
    >
      <button disabled={page <= 1} onClick={() => go(page - 1)}>
        이전
      </button>
      {shown.map((n, i) => (
        <span key={n}>
          {i > 0 && n - shown[i - 1] > 1 && (
            <span className="admin_sub">…</span>
          )}
          <button
            aria-label={`${n}페이지`}
            aria-current={n === page ? "page" : undefined}
            onClick={() => go(n)}
          >
            {n}
          </button>
        </span>
      ))}
      <button disabled={page >= last} onClick={() => go(page + 1)}>
        다음
      </button>
      <span className="admin_sub">
        전체 {num(total)}
        {unit} · 한 페이지 {size}
        {unit}
      </span>
    </nav>
  );
}

const KIND = (event: string): [string, string] =>
  isFail(event)
    ? ["bad", "실패"]
    : event === "$pageview"
      ? ["screen", "화면"]
      : event.startsWith("server_")
        ? ["sub", "서버"]
        : event.startsWith("$ai_")
          ? ["sub", "AI"]
          : event.startsWith("$")
            ? ["sub", "자동"]
            : ["act", "행동"];
const gapWords = (min: number) =>
  min >= 1440
    ? `${Math.floor(min / 1440)}일 뒤`
    : min >= 60
      ? `${Math.floor(min / 60)}시간 ${min % 60}분 뒤`
      : `${min}분 뒤`;

function Timeline({
  trace,
  setTrace,
}: {
  trace: Trace;
  setTrace: (trace: Trace) => void;
}) {
  const result = useMetric("user_timeline", {
    uid: trace.uid,
    page: trace.page,
  });
  const rows = result.data?.rows ?? [];
  const lines: ReactNode[] = [];
  let lastDay = "";
  let lastAt = 0;
  rows.forEach((r) => {
    const ts = String(r.ts);
    const day = ts.slice(0, 10);
    const at = new Date(ts.replace(" ", "T")).getTime();
    if (day !== lastDay) {
      lines.push(
        <tr key={`d${ts}${lines.length}`} className="admin_day">
          <td colSpan={5}>{dayWords(day)}</td>
        </tr>,
      );
      lastDay = day;
    } else if (lastAt && at - lastAt >= 30 * 60_000) {
      lines.push(
        <tr key={`g${ts}${lines.length}`} className="admin_gap">
          <td colSpan={5}>{gapWords(Math.round((at - lastAt) / 60_000))}</td>
        </tr>,
      );
    }
    lastAt = at;
    const event = String(r.event);
    const detail = [
      event === "$pageview" && (r.utm_source || r.referrer)
        ? `유입 ${[sourceWords(r.referrer), r.utm_source].filter((x) => x && x !== "—").join(" / ")}`
        : null,
      r.character_id != null ? `캐릭터 ${shortId(r.character_id)}` : null,
      r.room_id != null ? `방 ${shortId(r.room_id)}` : null,
      r.turn_index != null ? `턴 ${r.turn_index}` : null,
      r.reason != null ? `사유 ${r.reason}` : null,
      r.error_code != null ? `오류 ${r.error_code}` : null,
      r.model != null ? `모델 ${r.model}` : null,
    ].filter(Boolean);
    const [kind, kindWords] = KIND(event);
    lines.push(
      <tr key={String(r.id)} className={`admin_tl_${kind}`}>
        <td title={ts}>{ts.slice(11)}</td>
        <td>
          <span className="admin_kind" data-k={kind}>
            {kindWords}
          </span>
        </td>
        <td>{event}</td>
        <td>{r.page != null ? String(r.page) : text(r.path)}</td>
        <td>{detail.length ? detail.join(", ") : "—"}</td>
      </tr>,
    );
  });
  return (
    <>
      <div className="admin_scroll admin_tall">
        <table className="admin_table">
          <thead>
            <tr>
              <th>시각</th>
              <th>구분</th>
              <th>이벤트</th>
              <th>화면</th>
              <th>상세</th>
            </tr>
          </thead>
          <tbody>
            {result.isSuccess && rows.length ? (
              lines
            ) : (
              <tr>
                <td colSpan={5}>
                  <Status result={result} empty="기록이 없습니다." />
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
      <Pager
        total={Number(rows[0]?.total) || 0}
        size={100}
        page={trace.page}
        unit="개"
        go={(page) => setTrace({ ...trace, page })}
      />
    </>
  );
}

function Chats({
  trace,
  setTrace,
}: {
  trace: Trace;
  setTrace: (trace: Trace) => void;
}) {
  const chars = useMetric("user_chat_chars", { uid: trace.uid });
  const chats = useMetric(
    "user_chats",
    { uid: trace.uid, character: trace.character, page: trace.chatPage },
    trace.character !== "",
  );
  const rows = chats.data?.rows ?? [];
  const bubble = (
    who: string,
    words: string,
    len: Cell,
    cut: number,
    cls = "",
  ) => (
    <div className={`admin_bubble ${cls}`}>
      <span className="admin_bubble_who">{who}</span>
      {words}
      {Number(len) > cut ? " …(이하 생략)" : ""}
    </div>
  );
  return (
    <>
      {chars.isSuccess && chars.data.rows.length ? (
        <div className="admin_chars">
          {chars.data.rows.map((c) => {
            const key = String(c.key);
            return (
              <button
                key={key}
                className="admin_char"
                aria-pressed={key === trace.character}
                onClick={() =>
                  setTrace({
                    ...trace,
                    character: key === trace.character ? "" : key,
                    chatPage: 1,
                  })
                }
              >
                <b>
                  {c.character_name == null
                    ? "캐릭터 이름 없음"
                    : String(c.character_name)}
                </b>
                <span className="admin_sub">
                  채팅 {num(c.turns)}턴
                  {Number(c.fails) > 0 && (
                    <span className="admin_bad"> · 실패 {num(c.fails)}</span>
                  )}
                </span>
                <span className="admin_sub">마지막 {text(c.last_at)}</span>
              </button>
            );
          })}
        </div>
      ) : (
        <Status result={chars} empty="최근 30일 동안 채팅 기록이 없습니다." />
      )}
      {trace.character &&
        (chats.isSuccess && rows.length ? (
          <div className="admin_turns">
            {rows.map((r) => {
              const name =
                r.character_name == null
                  ? "캐릭터 이름 없음"
                  : String(r.character_name);
              const failed = yes(r.is_error);
              const reply = r.reply_text == null ? "" : String(r.reply_text);
              return (
                <div key={String(r.id)} className="admin_turn">
                  <div className="admin_sub">
                    {text(r.ts)} <b>{name}</b>
                  </div>
                  {bubble(
                    "사용자",
                    text(r.user_text),
                    r.user_len,
                    1000,
                    "user",
                  )}
                  {bubble(
                    name,
                    failed && !reply ? "응답 실패" : reply,
                    r.reply_len,
                    1500,
                    failed ? "admin_bad" : "",
                  )}
                </div>
              );
            })}
          </div>
        ) : (
          <Status result={chats} empty="최근 30일 동안 채팅 기록이 없습니다." />
        ))}
      {trace.character && (
        <Pager
          total={Number(rows[0]?.total) || 0}
          size={10}
          page={trace.chatPage}
          unit="턴"
          go={(chatPage) => setTrace({ ...trace, chatPage })}
        />
      )}
    </>
  );
}

const PAGE_SCREEN: Record<string, string> = {
  home: "home_viewed",
  chat_room: "chat_room_viewed",
  chat: "chat_room_viewed",
  me: "me_viewed",
};
const MILESTONES: Record<string, string> = {
  server_logged_out: "로그아웃",
  server_withdrawn: "탈퇴",
};
const KEY_EVENTS: Record<string, string> = {
  character_card_clicked: "캐릭터 선택",
  creator_profile_viewed: "제작자 프로필 봄",
  banner_clicked: "배너 누름",
  recent_chat_clicked: "최근 채팅 열기",
  server_room_created: "채팅방 생성",
  message_send_clicked: "메시지 보냄",
  server_turn_completed: "채팅 턴 완료",
  server_turn_failed: "채팅 턴 실패",
  server_turn_rejected: "채팅 턴 거절",
  message_reply_failed: "답장 실패",
  chat_deleted: "채팅 삭제",
  login_provider_clicked: "로그인 시도",
  login_failed: "로그인 실패",
  server_login_failed: "로그인 실패(서버)",
  server_login_cancelled: "로그인 취소",
  consent_agree_clicked: "약관 동의 누름",
  server_consents_recorded: "약관 동의 완료",
  consent_failed: "약관 동의 실패",
  adult_verification_submit_clicked: "성인 인증 제출",
  server_adult_verification_submitted: "성인 인증 처리",
  adult_verification_failed: "성인 인증 실패",
  safe_toggle_clicked: "SAFE 토글",
  locale_changed: "언어 변경",
  profile_updated: "프로필 수정",
  profile_update_failed: "프로필 수정 실패",
  logout_clicked: "로그아웃 누름",
  withdraw_confirmed: "탈퇴 확정",
  chat_open_failed: "채팅 열기 실패",
};
type Node = {
  key: string;
  words: string;
  kind: string;
  turns: number;
  fails: number;
  items: Map<string, { n: number; bad: boolean; at: string }>;
};
type Visit = { at: string; nodes: Node[]; current?: Node };

/** Screens of a visit in order; a 30-minute gap starts a new visit, a repeat screen is one node. */
export function visitsOf(rows: Row[]): Visit[] {
  const visits: Visit[] = [];
  let lastAt = 0;
  const node = (key: string, words: string, kind: string): Node => ({
    key,
    words,
    kind,
    turns: 0,
    fails: 0,
    items: new Map(),
  });
  const open = (visit: Visit, key: string) => {
    const prev = visit.nodes[visit.nodes.length - 1];
    if (prev?.key === key) return (visit.current = prev);
    const [words, kind] = SCREENS[key] ?? ["기타", "modal"];
    const next = node(key, words, kind);
    visit.nodes.push(next);
    return (visit.current = next);
  };
  for (const r of rows) {
    const event = String(r.event);
    const ts = String(r.ts);
    const at = new Date(ts.replace(" ", "T")).getTime();
    if (!visits.length || (lastAt && at - lastAt >= 30 * 60_000))
      visits.push({ at: ts.slice(11, 16), nodes: [] });
    lastAt = at;
    const visit = visits[visits.length - 1];
    if (SCREENS[event]) {
      open(visit, event);
      continue;
    }
    if (event === "server_login_succeeded" || MILESTONES[event]) {
      const words =
        MILESTONES[event] ?? (yes(r.is_new_member) ? "가입" : "로그인");
      visit.nodes.push(node(`${event}${at}`, words, "mile"));
      continue;
    }
    if (event.startsWith("$") && event !== "$exception") continue;
    const current =
      visit.current ?? open(visit, PAGE_SCREEN[String(r.page)] ?? "other");
    const bad = isFail(event);
    if (bad) current.fails += 1;
    if (event === "server_turn_completed") current.turns += 1;
    let label = KEY_EVENTS[event] ?? (bad ? event : null);
    if (!label) continue;
    const why = r.error_code ?? r.reason;
    if (bad && why != null) label += ` (${why})`;
    const item = current.items.get(label) ?? {
      n: 0,
      bad,
      at: ts.slice(11, 19),
    };
    item.n += 1;
    current.items.set(label, item);
  }
  return visits.filter((visit) => visit.nodes.length);
}

function DayFlow({ uid }: { uid: string }) {
  const result = useMetric("user_last_day", { uid });
  const rows = result.data?.rows ?? [];
  const [open, setOpen] = useState<string | null>(null);
  const day = rows.length ? String(rows[0].ts).slice(0, 10) : "";
  return (
    <div className="admin_flow">
      <h4>
        가장 최근 방문일의 흐름{" "}
        <span className="admin_sub">{day && dayWords(day)}</span>
      </h4>
      {result.isSuccess && rows.length ? (
        visitsOf(rows).map((visit, v) => {
          const picked = visit.nodes.find((n, i) => `${v}:${i}` === open);
          return (
            <div key={v} className="admin_visit">
              <span className="admin_sub">{visit.at}</span>
              <div>
                <div className="admin_chain">
                  {visit.nodes.map((n, i) => {
                    const id = `${v}:${i}`;
                    const cls = `admin_node${n.fails ? " admin_node_bad" : ""}`;
                    return (
                      <span key={id} className="admin_chain_item">
                        {i > 0 && <span aria-hidden="true">→</span>}
                        <span className="admin_node_col">
                          {n.items.size ? (
                            <button
                              className={cls}
                              data-k={n.kind}
                              aria-expanded={open === id}
                              onClick={() => setOpen(open === id ? null : id)}
                            >
                              {n.words}
                            </button>
                          ) : (
                            <span className={cls} data-k={n.kind}>
                              {n.words}
                            </span>
                          )}
                          <span className="admin_sub">
                            {n.turns ? `채팅 ${n.turns}턴` : ""}
                            {n.fails ? (
                              <span className="admin_bad">
                                {n.turns ? " · " : ""}실패 {n.fails}
                              </span>
                            ) : null}
                          </span>
                        </span>
                      </span>
                    );
                  })}
                </div>
                {picked && (
                  <div className="admin_acts">
                    <span className="admin_sub">{picked.words}에서 한 일</span>
                    {[...picked.items].map(([label, item]) => (
                      <span
                        key={label}
                        className={
                          item.bad ? "admin_act admin_bad" : "admin_act"
                        }
                        title={item.bad ? `처음 발생 ${item.at}` : undefined}
                      >
                        {label} {item.n}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          );
        })
      ) : (
        <Status result={result} empty="기록이 없습니다." />
      )}
    </div>
  );
}
