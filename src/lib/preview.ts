// Made-up data for `next dev` on a machine without the real keys, so the screen can be worked on
// alone. A deployment never reads this: see `preview` below.
type Row = Record<string, string | number | boolean | null>;
const days = Array.from({ length: 30 }, (_, i) => {
  const day = new Date(Date.UTC(2026, 11, 15 - 29 + i));
  return day.toISOString().slice(0, 10);
});
const funnel = (users: number[]) =>
  users.map((n, i) => ({
    step: i + 1,
    users: n,
    pct: Math.round((n / users[0]) * 1000) / 10,
    drop_pp: i ? Math.round(((users[i - 1] - n) / users[0]) * 1000) / 10 : null,
  }));
const steps = (n: number) =>
  Array.from({ length: 7 }, (_, i) => ({
    n: i + 1,
    eligible: n,
    returned: Math.round(n / (i + 2)),
    rate_pct: Math.round(1000 / (i + 2)) / 10,
  }));
const fails = [
  {
    label: "채팅 턴 실패",
    event: "server_turn_failed",
    stage: "stream",
    why: "ai_timeout",
    fails: 3,
    users: 2,
    last_at: "12-14 21:03",
  },
];
const turns = Array.from({ length: 12 }, (_, i) => ({
  id: `turn-${i}`,
  ts: `2026-12-14 21:${String(59 - i).padStart(2, "0")}:00`,
  character_name: "서윤",
  is_error: i === 3,
  user_text: `오늘 뭐 했어? ${i}`,
  user_len: 9,
  reply_text: i === 3 ? null : "*창밖을 보며* 너 기다렸지.",
  reply_len: 16,
  total: 12,
}));
export const dashboardRows: Record<string, (page: number) => Row[]> = {
  summary: () => [
    {
      dau: 12,
      wau: 54,
      mau: 80,
      stickiness_pct: 15,
      turns: 2400,
      chatters: 80,
      turns_per_chatter: 30,
    },
  ],
  daily: () =>
    days.map((day, i) => ({
      day,
      chatters: 4 + (i % 5),
      new_members: i % 3,
    })),
  activation: () => [{ signups: 40, activated: 22, rate_pct: 55 }],
  retention_daily: () => steps(40),
  retention_weekly: () => steps(120),
  ai_summary: () => [
    {
      calls: 2500,
      turns: 2400,
      users: 80,
      errors: 12,
      input_tokens: 4_200_000,
      output_tokens: 610_000,
      cost_usd: 18.4231,
      cost_per_turn_usd: 0.0077,
      cost_per_user_usd: 0.2303,
    },
  ],
  ai_daily: () =>
    days.map((day, i) => ({
      day,
      calls: 80 + i,
      tokens: 150_000 + i * 1000,
      cost_usd: 0.6,
    })),
  ai_by_model: () => [
    {
      provider: "deepseek",
      model: "deepseek-v4.1-flash",
      calls: 2000,
      input_tokens: 3_400_000,
      output_tokens: 500_000,
      cost_usd: 9.1,
    },
    {
      provider: "anthropic",
      model: "claude-opus-5-5",
      calls: 500,
      input_tokens: 800_000,
      output_tokens: 110_000,
      cost_usd: 9.3231,
    },
  ],
  gcp_cost: () => [
    { id: "2026-12", usd: 21.4, credit_usd: -21.4 },
    { id: "2026-11", usd: 48.12, credit_usd: -48.12 },
  ],
  ph_spend: () => [
    { key: "product_analytics", label: "Product analytics", total_usd: 0 },
    { key: "session_replay", label: "Session replay", total_usd: 0 },
  ],
  ph_usage: () => [
    { key: "events", label: "Events", total: 820_000 },
    { key: "recordings", label: "Recordings", total: 1200 },
  ],
  ph_events_daily: () =>
    days.map((day, i) => ({ day, events: 25_000 + i * 300 })),
  inc_summary: () => [
    {
      web_fails: 9,
      web_fails_24h: 1,
      web_fail_users: 6,
      error_screens: 2,
      not_found: 4,
      turns_done: 2400,
      turns_failed: 12,
      turn_fail_pct: 0.5,
      logins_ok: 140,
      logins_failed: 2,
      login_fail_pct: 1.4,
      merge_failed: 0,
      turns_rejected: 3,
      server_exceptions: 1,
      server_fails: 15,
      server_fails_24h: 2,
      ai_calls: 2500,
      ai_errors: 12,
      ai_error_pct: 0.5,
      ai_unavailable_turns: 4,
      ai_exceptions: 1,
      ai_fails: 14,
      ai_fails_24h: 1,
      gen_p95_s: 9.8,
      ttft_p95_s: 2.1,
    },
  ],
  inc_daily: () =>
    days.map((day, i) => ({
      day,
      web: i % 3,
      server: i % 2,
      ai: i % 4,
      ai_api: i % 2,
      ai_server: i % 3 === 0 ? 1 : 0,
    })),
  inc_web: () => [
    {
      label: "답장 받기 실패",
      event: "message_reply_failed",
      why: "ai_timeout",
      fails: 4,
      users: 3,
      last_at: "12-14 21:03",
    },
  ],
  inc_server: () => fails,
  inc_ai_server: () => fails,
  inc_ai: () => [
    {
      model: "deepseek-v4.1-flash",
      provider: "deepseek",
      calls: 2000,
      errors: 10,
      error_pct: 0.5,
      p50_s: 3.1,
      p95_s: 8.4,
      ttft_p95_s: 1.9,
    },
  ],
  users_recent: () => [
    {
      pid: "0193f2a4-7c1e-7b55-9a3d-2f4e8c1b6a90",
      account_id: "0193f2a4-7c1e-7b55-9a3d-2f4e8c1b6a91",
      email: "preview@example.com",
      is_member: true,
      country: "TW",
      referrer: "$direct",
      utm_source: null,
      first_seen: "2026-12-01 10:00",
      last_seen: "2026-12-14 21:59",
      events: 320,
      turns: 12,
    },
  ],
  user_profile: () => [
    {
      account_id: "0193f2a4-7c1e-7b55-9a3d-2f4e8c1b6a91",
      email: "preview@example.com",
      is_member: true,
      country: "TW",
      referrer: "$direct",
      utm_source: null,
      utm_medium: null,
      utm_campaign: null,
      utm_content: null,
      utm_term: null,
      landing_path: "/",
      device: "Desktop",
      first_seen: "2026-12-01 10:00",
      last_seen: "2026-12-14 21:59",
      events: 320,
      turns: 12,
      failed_turns: 1,
    },
  ],
  user_timeline: (page) =>
    Array.from({ length: page < 3 ? 100 : 50 }, (_, i) => ({
      id: `event-${page}-${i}`,
      ts: `2026-12-${String(10 + page).padStart(2, "0")} ${String(10 + Math.floor(i / 60)).padStart(2, "0")}:${String(i % 60).padStart(2, "0")}:00`,
      event:
        i % 10 === 0
          ? "$pageview"
          : i % 10 === 5
            ? "server_turn_failed"
            : "message_send_clicked",
      page: "chat_room",
      path: "/chats/1",
      character_id: null,
      room_id: null,
      turn_index: null,
      reason: null,
      error_code: i % 10 === 5 ? "ai_timeout" : null,
      model: null,
      referrer: null,
      utm_source: null,
      total: 250,
    })),
  user_last_day: () => [
    {
      ts: "2026-12-14 21:00:00",
      event: "home_viewed",
      page: "home",
      path: "/",
      error_code: null,
      is_new_member: null,
      reason: null,
    },
    {
      ts: "2026-12-14 21:01:00",
      event: "character_card_clicked",
      page: "home",
      path: "/",
      error_code: null,
      is_new_member: null,
      reason: null,
    },
    {
      ts: "2026-12-14 21:02:00",
      event: "chat_room_viewed",
      page: "chat_room",
      path: "/chats/1",
      error_code: null,
      is_new_member: null,
      reason: null,
    },
    {
      ts: "2026-12-14 21:03:00",
      event: "server_turn_completed",
      page: "chat_room",
      path: "/chats/1",
      error_code: null,
      is_new_member: null,
      reason: null,
    },
  ],
  user_chat_chars: () => [
    {
      key: "hEC849CEC9CA4",
      character_name: "서윤",
      turns: 12,
      fails: 1,
      last_at: "2026-12-14 21:59",
    },
    {
      key: "hEB8F84EC9DB4",
      character_name: "도윤",
      turns: 3,
      fails: 0,
      last_at: "2026-12-10 11:00",
    },
  ],
  user_chats: (page) => turns.slice((page - 1) * 10, page * 10),
  screen_moves: () => [
    { from_screen: "start", to_screen: "home_viewed", moves: 100 },
    { from_screen: "home_viewed", to_screen: "chat_room_viewed", moves: 60 },
    { from_screen: "home_viewed", to_screen: "exit", moves: 40 },
    { from_screen: "chat_room_viewed", to_screen: "exit", moves: 60 },
  ],
  feedback_summary: () => [
    { viewed: 20, submitted: 8, rate_pct: 40, avg_score: 3.8 },
  ],
  feedback_list: () => [
    {
      ts: "2026-12-14 21:50",
      account_id: "0193f2a4-7c1e-7b55-9a3d-2f4e8c1b6a91",
      email: "preview@example.com",
      character_name: "서윤",
      turns: 14,
      score: 4,
      comment: "답장이 조금 느려요",
    },
    {
      ts: "2026-12-13 09:10",
      account_id: "0193f2a4-7c1e-7b55-9a3d-2f4e8c1b6a92",
      email: null,
      character_name: "도윤",
      turns: 10,
      score: 5,
      comment: "",
    },
  ],
  funnel_chat: () => funnel([100, 60, 45, 40]),
  funnel_login: () => funnel([100, 30, 20]),
  funnel_consent: () => funnel([50, 45, 44]),
  funnel_adult: () => funnel([20, 12]),
  funnel_login_modal: () => funnel([30, 24, 20]),
};

/** True only in `next dev`, and only for a source whose setting is missing. */
export const preview = (setting: string | undefined) =>
  process.env.NODE_ENV === "development" && !setting;

export const previewFeedback = {
  enabled: true,
  min_turns: 10,
  rollout_pct: 100,
};

export const previewModels = [
  {
    id: "deepseek_low",
    name: "DeepSeek",
    provider: "deepseek",
    credits_per_turn: 1,
    enabled: true,
    is_default: true,
  },
  {
    id: "opus_low",
    name: "Opus",
    provider: "anthropic",
    credits_per_turn: 5,
    enabled: true,
    is_default: false,
  },
  {
    id: "luna_none",
    name: "Luna",
    provider: "openai",
    credits_per_turn: 3,
    enabled: false,
    is_default: false,
  },
];
