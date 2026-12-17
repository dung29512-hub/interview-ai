// Tên hiển thị của hệ thống (đổi ở đây là đổi toàn bộ giao diện)
export const BRAND = "Interview Lab";

/**
 * Thông tin hiển thị của 3 thành viên hội đồng (nhân vật ảo do AI tạo bằng Kling / PixVerse).
 * Ảnh đại diện: public/avatars/<key>.jpg (lấy từ khung hình của clip)
 * Video: public/avatars/<key>-idle.mp4 (nghe), <key>-talk.mp4 (nói), <key>-think.mp4 (ghi chép, tuỳ chọn)
 */
export const USE_AGENT_VIDEO = true;

export const AGENTS = [
  { key: "hr", name: "Chị Mai", fullName: "Trần Thị Mai", title: "HR", color: "#e8710a", hasThink: true },
  { key: "tech_lead", name: "Anh Daniel", fullName: "Daniel Carter", title: "Tech Lead", color: "#1a73e8" },
  { key: "manager", name: "Chị Emily", fullName: "Emily Watson", title: "Manager", color: "#188038", hasThink: true },
].map((a) => ({
  ...a,
  photo: `/avatars/${a.key}.jpg`,
  // Mỗi clip là vòng lặp "tiến – lùi" 10 giây nên lặp lại không bị giật
  videos: {
    idle: `/avatars/${a.key}-idle.mp4`,                          // đang nghe
    talk: `/avatars/${a.key}-talk.mp4`,                          // đang nói
    think: a.hasThink ? `/avatars/${a.key}-think.mp4` : null,    // đang ghi chép (HR, Manager)
  },
})).map((a) => ({ ...a, defaultMedia: { photo: a.photo, videos: { ...a.videos } } }));

/** Ảnh/clip admin đã tải lên (site.agents[k].media) thay cho bộ mặc định.
 *  Đã thay người mà chưa có clip thì chỉ dùng ảnh, không lẫn clip của người cũ. */
export function mediaFor(key, media) {
  const def = AGENTS.find((a) => a.key === key)?.defaultMedia;
  const m = media || {};
  if (!def) return null;
  if (!m.photo && !m.idle && !m.talk && !m.think) return { photo: def.photo, videos: { ...def.videos } };
  return { photo: m.photo || def.photo, videos: { idle: m.idle || null, talk: m.talk || null, think: m.think || null } };
}

export const AGENT_BY_KEY = Object.fromEntries(AGENTS.map((a) => [a.key, a]));

export function formatDate(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

// Báo cáo tiếng Anh (công ty nước ngoài): dịch tên tiêu chí và nhãn cố định
export const CRITERIA_EN = {
  "Giao tiếp": "Communication", "Thái độ và động lực": "Attitude and motivation", "Phù hợp văn hoá": "Culture fit",
  "Kiến thức chuyên môn": "Technical knowledge", "Kinh nghiệm dự án": "Project experience", "Tư duy kỹ thuật": "Technical thinking",
  "Giải quyết vấn đề": "Problem solving", "Làm việc nhóm": "Teamwork", "Tinh thần trách nhiệm": "Responsibility",
};
export const UNDERSTANDING_EN = {
  "Hiểu bản chất": "Deep understanding", "Học thuộc / bề mặt": "Memorised / surface level", "Chưa đủ dữ liệu": "Not enough evidence",
};

// Nghiệp vụ của từng tác nhân (khớp biểu đồ use-case UC02–UC12).
// Dùng cho menu thả xuống "Chức năng" trên thanh menu và thanh bên trang quản trị.
export const USER_FEATURES = [
  { code: "UC02", name: "Quản lý hồ sơ cá nhân", links: [["Hồ sơ cá nhân và bảo mật", "/account"], ["Quản lý CV", "/cvs"]],
    subs: "Xem, cập nhật hồ sơ · Đổi mật khẩu · Ảnh đại diện · CV · Cài đặt thông báo · Xóa tài khoản" },
  { code: "UC03", name: "Tra cứu thông tin tuyển dụng", links: [["Thư viện tin tuyển dụng (JD)", "/companies"]],
    subs: "Tìm kiếm, lọc JD · Xem chi tiết · Thông tin nhà tuyển dụng · Đối chiếu CV với JD" },
  { code: "UC04", name: "Quản lý buổi phỏng vấn cá nhân", links: [["Tạo buổi phỏng vấn", "/new"], ["Danh sách buổi phỏng vấn", "/history"], ["Buổi phỏng vấn mẫu", "/showcase"]],
    subs: "Tạo buổi · Chọn CV, chế độ · Tham gia, trả lời · Nhận kết quả (web, Gmail)" },
  { code: "UC05", name: "Tra cứu lịch sử phỏng vấn", links: [["Lịch sử và kết quả", "/history"]],
    subs: "Danh sách buổi đã làm · Điểm, nhận xét · Đề xuất cải thiện · Bản ghi" },
  { code: "UC06", name: "Lập kế hoạch phát triển năng lực", links: [["Lộ trình năng lực", "/improve"]],
    subs: "Đánh giá năng lực · Kỹ năng còn thiếu · Đề xuất · Theo dõi tiến độ" },
];

export const ADMIN_FEATURES = [
  { code: "UC07", name: "Xem báo cáo thống kê", links: [["Tổng quan thống kê", "/admin"]],
    subs: "Người dùng · Buổi phỏng vấn · Kết quả · Lượt sử dụng · Mức độ hoạt động" },
  { code: "UC08", name: "Quản lý người dùng", links: [["Danh sách người dùng", "/admin/users"]],
    subs: "Tìm kiếm, xem chi tiết · Thêm, sửa, phân quyền · Khóa, mở khóa, xóa · Đặt lại mật khẩu" },
  { code: "UC09", name: "Quản lý buổi phỏng vấn", links: [["Danh sách buổi phỏng vấn", "/admin/interviews"]],
    subs: "Danh sách, chi tiết · Báo cáo, bản ghi · Theo dõi trạng thái" },
  { code: "UC10", name: "Quản lý cấu hình hệ thống", links: [["Cấu hình phỏng vấn và chấm điểm", "/admin/settings"]],
    subs: "Cấu hình phỏng vấn · Tiêu chí chấm · Cấp độ, thời lượng · Khôi phục mặc định" },
  { code: "UC11", name: "Quản lý nội dung", links: [["Công ty và JD", "/admin/companies"], ["Kho câu hỏi", "/admin/questions"], ["CV mẫu", "/admin/sample_cvs"],
    ["Buổi phỏng vấn mẫu", "/admin/showcase"], ["Hội đồng phỏng vấn (ảnh, video, giọng)", "/admin/panel"], ["Giao diện và trang chủ", "/admin/site"]],
    subs: "Công ty, JD · Kho câu hỏi · CV mẫu · Buổi mẫu · Giao diện" },
  { code: "UC12", name: "Quản lý thông báo", links: [["Gửi và xem thông báo", "/admin/notify"]],
    subs: "Soạn, gửi · Danh sách đã gửi · Thông báo tự động · Sự kiện gửi" },
];
