// Nội dung động của trang (thương hiệu, màu, tên hội đồng, các khối trang giới thiệu) do admin sửa
import { createContext, useCallback, useContext, useEffect, useState } from "react";
import api from "./api.js";
import { AGENT_BY_KEY, mediaFor } from "./constants.js";

const SiteContext = createContext(null);
export const useSite = () => useContext(SiteContext);

export function applySite(site) {
  if (!site) return;
  const root = document.documentElement.style;
  const t = site.theme || {};
  if (t.ink) root.setProperty("--ink", t.ink);
  if (t.primary) root.setProperty("--primary", t.primary);
  if (t.bg) root.setProperty("--bg", t.bg);
  if (t.stage) root.setProperty("--stage", t.stage);
  // tên và chức danh hội đồng hiển thị ở mọi trang
  Object.entries(site.agents || {}).forEach(([k, a]) => {
    if (AGENT_BY_KEY[k]) Object.assign(AGENT_BY_KEY[k], { name: a.name, fullName: a.full_name, title: a.title }, mediaFor(k, a.media));
  });
  document.title = `${site.brand}${site.tagline ? ` – ${site.tagline}` : ""}`;
}

export function SiteProvider({ children }) {
  const [site, setSite] = useState(null);
  const [failed, setFailed] = useState(false);

  const reload = useCallback(() => api.get("/site")
    .then((r) => { applySite(r.data); setSite(r.data); })
    .catch(() => setFailed(true)), []);

  useEffect(() => { reload(); }, [reload]);

  if (!site && !failed) return <div className="page center muted">Đang tải…</div>;
  // Máy chủ chưa chạy: vẫn hiện được trang đăng nhập với tên mặc định
  const value = site || { brand: "Interview Lab", logo_text: "IL", blocks: [], agents: {}, theme: {} };
  return <SiteContext.Provider value={{ site: value, reload, setSite: (s) => { applySite(s); setSite(s); } }}>{children}</SiteContext.Provider>;
}
