import axios from "axios";

const api = axios.create({ baseURL: "/api", timeout: 180000 });

api.interceptors.request.use((cfg) => {
  const token = localStorage.getItem("token");
  if (token) cfg.headers.Authorization = `Bearer ${token}`;
  return cfg;
});

api.interceptors.response.use(
  (res) => res,
  (err) => {
    if (err.response?.status === 401) {
      localStorage.removeItem("token");
      if (window.location.pathname !== "/login") window.location.href = "/login";
    }
    return Promise.reject(err);
  }
);

export async function errMsg(e) {
  let detail = e?.response?.data?.detail;
  // Lỗi từ request trả blob (TTS)
  if (!detail && e?.response?.data instanceof Blob) {
    try {
      detail = JSON.parse(await e.response.data.text()).detail;
    } catch {
      /* bỏ qua */
    }
  }
  if (Array.isArray(detail)) return detail.map((d) => d.msg).join(", ");
  if (detail) return detail;
  if (e?.code === "ECONNABORTED") return "Máy chủ phản hồi quá lâu, hãy thử lại";
  if (!e?.response) return "Không kết nối được máy chủ. Backend đã chạy chưa?";
  return "Có lỗi xảy ra, hãy thử lại";
}

export default api;
