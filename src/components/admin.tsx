"use client";
import { useCallback, useEffect, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";
import { api, ApiError, request } from "@/lib/api";
import { type Draft, modelPatches } from "@/lib/models";
import {
  Dashboard,
  noTrace,
  refreshDashboard,
  usePersisted,
} from "./dashboard";

const adminModelSchema = z.object({
  id: z.string(),
  name: z.string(),
  provider: z.string(),
  credits_per_turn: z.number(),
  enabled: z.boolean(),
  is_default: z.boolean(),
});
type AdminModel = z.infer<typeof adminModelSchema>;
const adminModelsSchema = z.object({ models: z.array(adminModelSchema) });

const LOGOS = new Set(["anthropic", "deepseek", "openai"]);
function ProviderLogo({ provider }: { provider: string }) {
  if (!LOGOS.has(provider)) return null;
  return (
    // A small local SVG: nothing for next/image to resize.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      className="provider_logo"
      src={`/images/providers/${provider}.svg`}
      alt=""
    />
  );
}

const failureText = (error: unknown) =>
  error instanceof ApiError && error.code === "default_model_must_be_enabled"
    ? "기본 모델은 켜져 있어야 합니다."
    : `처리하지 못했습니다. (${error instanceof ApiError ? error.code : "error"})`;

// The dashboard comes first; the models are one section of the menu.
const MENUS = [
  ["performance", "성과 지표"],
  ["cost", "비용 지표"],
  ["incidents", "장애 지표"],
  ["users", "유저 트레이싱"],
  ["paths", "화면별 이탈률"],
  ["feedback", "유저 피드백"],
  ["models", "모델 관리"],
] as const;

/** The admin screen: its menu, the models and the dashboard. */
export function Admin() {
  const query = useQueryClient();
  const key = ["admin_models"];
  const [toast, setToast] = useState("");
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(""), 4000);
    return () => clearTimeout(timer);
  }, [toast]);
  const notice = setToast;
  const result = useQuery({
    queryKey: key,
    queryFn: ({ signal }) =>
      api("/admin/chat-models", adminModelsSchema, { signal }),
    refetchOnMount: "always",
    retry: false,
  });
  const [busy, setBusy] = useState(false);
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const [defaultId, setDefaultId] = useState<string | null>(null);
  const [menu, setMenu] = usePersisted("admin_menu", "performance");
  const [folded, setFolded] = usePersisted("admin_menu_folded", "");
  const [theme, setTheme] = usePersisted("admin_theme", "dark");
  const [trace, setTrace] = useState(noTrace);
  const [refreshing, setRefreshing] = useState(false);
  // A metric refused with 404: the models are read again, and only if the session is gone
  // too does the login show; otherwise that metric alone shows its failure.
  const lost = useCallback(
    () => void query.invalidateQueries({ queryKey: ["admin_models"] }),
    [query],
  );
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.code === "KeyB") {
        event.preventDefault();
        if (!event.repeat) setFolded(folded ? "" : "1");
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [folded, setFolded]);
  // No admin session, or it lapsed: sign in first.
  if (result.error instanceof ApiError && result.error.status === 404)
    return <AdminLogin />;
  const models = result.data?.models ?? [];
  const patches = modelPatches(models, drafts, defaultId);
  const shownDefault = defaultId ?? models.find((m) => m.is_default)?.id;
  // Edits wait in the drafts until 적용: then one request per changed model. A failure
  // keeps the drafts, and the list read again leaves only what is still unsaved to retry.
  const apply = async () => {
    if (busy) return;
    setBusy(true);
    try {
      for (const [id, body] of patches)
        await request(`/admin/chat-models/${id}`, {
          method: "PATCH",
          body: JSON.stringify(body),
        });
      setDrafts({});
      setDefaultId(null);
    } catch (error) {
      // A lapsed session shows the login screen once the list is read again.
      if (!(error instanceof ApiError && error.status === 404))
        notice(failureText(error));
    } finally {
      await query.invalidateQueries({ queryKey: key });
      setBusy(false);
    }
  };
  const current = MENUS.find(([id]) => id === menu) ?? MENUS[0];
  return (
    <div
      className={`admin_shell${folded ? " folded" : ""}${theme === "light" ? " light" : ""}`}
    >
      <nav className="admin_nav" aria-label="관리자 메뉴">
        <div className="admin_brand">
          <button
            className="admin_toggle"
            aria-label="메뉴"
            aria-expanded={!folded}
            onClick={() => setFolded(folded ? "" : "1")}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 7h16M4 12h16M4 17h16" />
            </svg>
          </button>
          {!folded && <strong>dopia 관리자</strong>}
        </div>
        {!folded && (
          <>
            <div className="admin_menu">
              {MENUS.map(([id, label]) => (
                <button
                  key={id}
                  aria-current={id === current[0] ? "page" : undefined}
                  onClick={() => setMenu(id)}
                >
                  {label}
                </button>
              ))}
            </div>
          </>
        )}
      </nav>
      <main id="main" className="admin_main">
        <div className="admin_head">
          <h1>{current[0] === "models" ? "모델" : current[1]}</h1>
          <div className="admin_head_buttons">
            <button
              className="admin_icon"
              aria-label={theme === "light" ? "다크 모드" : "라이트 모드"}
              title={theme === "light" ? "다크 모드" : "라이트 모드"}
              onClick={() => setTheme(theme === "light" ? "dark" : "light")}
            >
              {theme === "light" ? (
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z" />
                </svg>
              ) : (
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="12" cy="12" r="4" />
                  <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
                </svg>
              )}
            </button>
            {current[0] === "models" ? (
              <button
                className="button primary"
                disabled={busy || !patches.length}
                onClick={() => void apply()}
              >
                적용
              </button>
            ) : (
              <button
                className="admin_icon"
                aria-label="새로고침"
                title="새로고침"
                disabled={refreshing}
                onClick={() => {
                  setRefreshing(true);
                  void refreshDashboard(query).finally(() =>
                    setRefreshing(false),
                  );
                }}
              >
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <path d="M20 12a8 8 0 1 1-2.3-5.7M20 4v5h-5" />
                </svg>
              </button>
            )}
            <button
              className="button"
              onClick={() =>
                void request("/admin/logout", { method: "POST" })
                  .catch((error) => notice(failureText(error)))
                  .finally(() => query.invalidateQueries({ queryKey: key }))
              }
            >
              로그아웃
            </button>
          </div>
        </div>
        {current[0] !== "models" ? (
          <div className="admin_stack">
            <Dashboard
              menu={current[0]}
              lost={lost}
              trace={trace}
              setTrace={setTrace}
              traceUser={(uid) => {
                setTrace({ ...noTrace, uid });
                setMenu("users");
              }}
            />
          </div>
        ) : result.isPending ? (
          <p className="admin_msg">불러오는 중…</p>
        ) : result.isError ? (
          <p className="admin_msg">
            불러오지 못했습니다.{" "}
            <button className="button" onClick={() => void result.refetch()}>
              다시 불러오기
            </button>
          </p>
        ) : (
          <table className="admin_models">
            <thead>
              <tr>
                <th />
                <th>모델 ID</th>
                <th>표시 이름</th>
                <th>턴당 크레딧</th>
                <th>켜짐</th>
                <th>기본</th>
              </tr>
            </thead>
            <tbody>
              {models.map((model) => (
                <Row
                  key={model.id}
                  model={model}
                  draft={drafts[model.id] ?? {}}
                  isDefault={model.id === shownDefault}
                  busy={busy}
                  edit={(draft) =>
                    setDrafts((all) => ({
                      ...all,
                      [model.id]: { ...all[model.id], ...draft },
                    }))
                  }
                  makeDefault={() => setDefaultId(model.id)}
                />
              ))}
            </tbody>
          </table>
        )}
      </main>
      <p className={`toast${toast ? " visible" : ""}`} role="status">
        {toast}
      </p>
    </div>
  );
}

function Row({
  model,
  draft,
  isDefault,
  busy,
  edit,
  makeDefault,
}: {
  model: AdminModel;
  draft: Draft;
  isDefault: boolean;
  busy: boolean;
  edit: (draft: Draft) => void;
  makeDefault: () => void;
}) {
  const enabled = draft.enabled ?? model.enabled;
  return (
    <tr>
      <td>
        <ProviderLogo provider={model.provider} />
      </td>
      <td className="admin_model_id">{model.id}</td>
      <td>
        <input
          aria-label={`${model.id} 표시 이름`}
          value={draft.name ?? model.name}
          maxLength={40}
          disabled={busy}
          onChange={(event) => edit({ name: event.target.value })}
        />
      </td>
      <td>
        <input
          aria-label={`${model.id} 턴당 크레딧`}
          type="number"
          min={0}
          max={1000}
          step={1}
          value={draft.credits ?? String(model.credits_per_turn)}
          disabled={busy}
          onChange={(event) => edit({ credits: event.target.value })}
        />
      </td>
      <td>
        <input
          aria-label={`${model.id} 켜짐`}
          type="checkbox"
          role="switch"
          checked={enabled}
          // The default model stays on.
          disabled={busy || isDefault}
          onChange={(event) => edit({ enabled: event.target.checked })}
        />
      </td>
      <td>
        <input
          aria-label={`${model.id} 기본 모델`}
          type="radio"
          name="default_model"
          checked={isDefault}
          // A model that is off cannot be the default.
          disabled={busy || !enabled}
          onChange={makeDefault}
        />
      </td>
    </tr>
  );
}

/** Google login; only the addresses in ADMIN_EMAILS get in. */
function AdminLogin() {
  // Shown only after the list came back 404 in the browser, so window is there.
  const [denied] = useState(
    () => new URLSearchParams(window.location.search).get("denied") === "1",
  );
  const [busy, setBusy] = useState(false);
  // Back from Google without finishing: the restored page lets the button be pressed again.
  useEffect(() => {
    const onShow = (event: PageTransitionEvent) => {
      if (event.persisted) setBusy(false);
    };
    window.addEventListener("pageshow", onShow);
    return () => window.removeEventListener("pageshow", onShow);
  }, []);
  return (
    <main id="main" className="admin_page admin_login">
      <h1>관리자 로그인</h1>
      {denied && <p role="alert">잘못된 접근입니다.</p>}
      <button
        className="button provider google"
        disabled={busy}
        onClick={() => {
          setBusy(true);
          window.location.assign("/api/auth/start");
        }}
      >
        <b className="google_mark" aria-hidden="true">
          G
        </b>
        구글로 로그인
      </button>
    </main>
  );
}
