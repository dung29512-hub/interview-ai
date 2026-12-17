// Khai báo các trường soạn thảo cho từng loại nội dung động (xem backend/content.py)
const AGENT_OPTS = [{ value: "hr", label: "HR" }, { value: "tech_lead", label: "Tech Lead" }, { value: "manager", label: "Manager" }];
const BLOCK_NAMES = { about: "Giới thiệu về hệ thống", hero: "Phần mở đầu (video hội đồng + hội thoại)", process: "Quy trình buổi phỏng vấn", panel: "Giới thiệu hội đồng",
  rules: "Cách chấm điểm", companies: "Loại công ty", faq: "Hỏi đáp", cta: "Lời kêu gọi cuối trang" };

export function buildSchemas(catalog) {
  const pos = catalog.positions.map((p) => ({ value: p.id, label: p.name }));
  const lv = catalog.levels.map((l) => ({ value: l.id, label: l.name }));
  const ct = catalog.company_types.map((c) => ({ value: c.id, label: c.name }));
  return {
    companies: {
      title: "Công ty và JD", kind: "list", addLabel: "Thêm công ty",
      itemTitle: (c) => c.name || "(công ty mới)", itemSub: (c) => `${ct.find((x) => x.value === c.type)?.label || ""}, ${c.jobs?.length || 0} vị trí`,
      newItem: () => ({ id: `cong-ty-${Date.now().toString(36)}`, name: "", type: "general", location: "", size: "", industry: "", about: "",
        culture: [], requirements: "", jobs: [{ title: "", position_id: pos[0].value, level: "fresher", jd: "" }] }),
      fields: [
        { key: "name", label: "Tên công ty" },
        { key: "id", label: "Mã (dùng trong đường dẫn, không dấu)", hint: "vd. lotus-commerce" },
        { key: "type", label: "Loại hình", type: "select", options: ct, required: true, hint: "(công ty nước ngoài phỏng vấn tiếng Anh)" },
        { key: "location", label: "Địa điểm" },
        { key: "size", label: "Quy mô" },
        { key: "industry", label: "Lĩnh vực" },
        { key: "about", label: "Giới thiệu", type: "textarea", rows: 3 },
        { key: "culture", label: "Văn hoá làm việc", type: "lines" },
        { key: "requirements", label: "Yêu cầu riêng (đưa vào câu hỏi của hội đồng)", type: "textarea", rows: 3 },
        { key: "jobs", label: "Vị trí đang tuyển", type: "list", addLabel: "Thêm vị trí", itemTitle: (j) => j.title || "(vị trí mới)",
          newItem: () => ({ title: "", position_id: pos[0].value, level: "fresher", jd: "" }),
          fields: [
            { key: "title", label: "Tên vị trí hiển thị" },
            { key: "position_id", label: "Thuộc khung năng lực", type: "select", options: pos, required: true },
            { key: "level", label: "Cấp độ", type: "select", options: lv, required: true },
            { key: "jd", label: "Mô tả công việc (JD)", type: "textarea", rows: 8 },
          ] },
      ],
    },

    sample_cvs: {
      title: "CV mẫu", kind: "list", addLabel: "Thêm CV mẫu",
      itemTitle: (c) => c.title || "(CV mới)", itemSub: (c) => (c.quality === "good" ? "Bản tốt" : "Bản cần sửa"),
      newItem: () => ({ id: `cv-${Date.now().toString(36)}`, title: "", position_id: pos[0].value, quality: "good", summary: "", text: "", notes: [] }),
      fields: [
        { key: "title", label: "Tiêu đề" },
        { key: "position_id", label: "Vị trí", type: "select", options: pos, required: true },
        { key: "quality", label: "Loại", type: "select", required: true, options: [{ value: "good", label: "Bản tốt" }, { value: "weak", label: "Bản cần sửa" }] },
        { key: "summary", label: "Tóm tắt", type: "textarea", rows: 2 },
        { key: "text", label: "Nội dung CV", type: "textarea", rows: 14 },
        { key: "notes", label: "Chú thích", type: "list", addLabel: "Thêm chú thích", itemTitle: (n) => `${{ good: "Tốt", bad: "Cần sửa", tip: "Gợi ý" }[n.type] || ""}: ${n.part || ""}`,
          newItem: () => ({ type: "good", part: "", note: "" }),
          fields: [
            { key: "type", label: "Loại", type: "select", required: true, options: [{ value: "good", label: "Tốt" }, { value: "bad", label: "Cần sửa" }, { value: "tip", label: "Gợi ý" }] },
            { key: "part", label: "Phần trong CV" },
            { key: "note", label: "Nhận xét", type: "textarea", rows: 2 },
          ] },
      ],
    },

    showcase: (companies) => ({
      title: "Buổi phỏng vấn mẫu", kind: "list", addLabel: "Thêm buổi mẫu",
      itemTitle: (s) => s.title || "(buổi mẫu mới)", itemSub: (s) => `${s.verdict || ""} ${s.score || ""}`,
      newItem: () => ({ id: `mau-${Date.now().toString(36)}`, title: "", company_id: companies[0]?.id, position: "", level: "Fresher",
        verdict: "Đạt", score: 7, summary: "", highlights: [], candidate_voice: "candidate_m", messages: [] }),
      fields: [
        { key: "title", label: "Tiêu đề" },
        { key: "company_id", label: "Công ty", type: "select", required: true, options: companies.map((c) => ({ value: c.id, label: c.name })),
          hint: "(ngôn ngữ buổi mẫu theo loại công ty)" },
        { key: "position", label: "Vị trí" },
        { key: "level", label: "Cấp độ" },
        { key: "verdict", label: "Kết luận", type: "select", required: true, options: [{ value: "Đạt", label: "Đạt" }, { value: "Không đạt", label: "Không đạt" }] },
        { key: "score", label: "Điểm", type: "number", step: 0.1, min: 0, max: 10 },
        { key: "candidate_voice", label: "Giọng ứng viên", type: "select", required: true, options: [{ value: "candidate_f", label: "Nữ" }, { value: "candidate_m", label: "Nam" }] },
        { key: "summary", label: "Tóm tắt", type: "textarea", rows: 2 },
        { key: "highlights", label: "Điểm rút ra", type: "lines" },
        { key: "messages", label: "Lời thoại", type: "list", addLabel: "Thêm lượt thoại",
          itemTitle: (m) => `${{ hr: "HR", tech_lead: "Tech Lead", manager: "Manager", candidate: "Ứng viên" }[m.agent] || "?"}: ${(m.content || "").slice(0, 60)}`,
          newItem: () => ({ agent: "candidate", content: "", note: "" }),
          fields: [
            { key: "agent", label: "Người nói", type: "select", required: true, options: [...AGENT_OPTS, { value: "candidate", label: "Ứng viên" }] },
            { key: "content", label: "Nội dung", type: "textarea", rows: 3 },
            { key: "note", label: "Nhận xét (hiện khi phát lại)", type: "textarea", rows: 2, show: (m) => m.agent === "candidate" },
          ] },
      ],
    }),

    questions: {
      title: "Kho câu hỏi", kind: "list", addLabel: "Thêm câu hỏi", filter: true,
      itemTitle: (q) => q.q || "(câu hỏi mới)", itemSub: (q) => `${AGENT_OPTS.find((a) => a.value === q.agent)?.label}, ${q.level}, ${q.competency}`,
      newItem: () => ({ agent: "tech_lead", positions: ["*"], level: "fresher", competency: "", q: "", key_points: [], source: "" }),
      fields: [
        { key: "agent", label: "Người hỏi", type: "select", options: AGENT_OPTS, required: true },
        { key: "level", label: "Cấp độ", type: "select", options: lv, required: true },
        { key: "positions", label: "Vị trí áp dụng", type: "lines", rows: 2, hint: `(dấu * là mọi vị trí; mã: ${catalog.positions.map((p) => p.id).join(", ")})` },
        { key: "competency", label: "Năng lực" },
        { key: "q", label: "Câu hỏi", type: "textarea", rows: 2 },
        { key: "key_points", label: "Ý chính của đáp án chuẩn (dùng để chấm)", type: "lines", rows: 4 },
        { key: "source", label: "Nguồn tham khảo" },
      ],
    },

    settings: {
      title: "Cấu hình phỏng vấn và chấm điểm", kind: "object",
      fields: [
        { key: "interview_minutes", label: "Thời lượng mục tiêu (phút)", type: "number", min: 5, max: 60,
          hint: "(áp dụng cho các buổi tạo SAU khi lưu; buổi đã tạo giữ nguyên bộ luật lúc bắt đầu)" },
        { key: "min_q_per_agent", label: "Số câu tối thiểu mỗi người", type: "number", min: 1, max: 10 },
        { key: "max_q_per_agent", label: "Số câu tối đa mỗi người", type: "number", min: 1, max: 10 },
        { key: "question_time_limit", label: "Thời gian trả lời một câu (giây)", type: "number", min: 30 },
        { key: "coding_time_limit", label: "Thời gian làm bài code (giây)", type: "number", min: 60 },
        { key: "result_delay_minutes", label: "Gửi kết quả qua email sau (phút)", type: "number", min: 0 },
        { key: "knockout_score", label: "Điểm liệt (tiêu chí ≤ mức này là không đạt)", type: "number", min: 0, max: 10 },
        { key: "moderation_tolerance", label: "Độ lệch cho phép giữa hai lần chấm", type: "number", step: 0.1, min: 0, max: 5 },
        { key: "min_answer_words", label: "Câu trả lời ngắn hơn (từ) thì hỏi sâu", type: "number", min: 1 },
        { key: "max_interviews_per_day", label: "Số buổi tối đa mỗi người mỗi ngày", type: "number", min: 1 },
        { key: "audio_retention_days", label: "Số ngày lưu ghi âm (sau đó tự xoá, giữ biên bản chữ)", type: "number", min: 1, max: 365 },
        { key: "levels", label: "Cấp độ", type: "object", fields: catalog.levels.map((l) => ({
          key: l.id, label: l.name, type: "object", fields: [
            { key: "pass_score", label: "Ngưỡng đạt", type: "number", step: 0.1, min: 0, max: 10 },
            { key: "difficulty", label: "Độ khó câu hỏi", type: "textarea", rows: 2 },
            { key: "github_required", label: "Bắt buộc có GitHub", type: "checkbox",
              hint: "(mặc định tắt: GitHub chỉ khuyến khích; bật khi JD yêu cầu)" },
          ] })) },
        { key: "company_types", label: "Loại hình công ty", type: "object", fields: catalog.company_types.map((c) => ({
          key: c.id, label: c.name, type: "object", fields: [
            { key: "name", label: "Tên hiển thị" },
            { key: "name_en", label: "Tên tiếng Anh (báo cáo công ty nước ngoài)" },
            { key: "focus", label: "Hội đồng coi trọng", type: "textarea", rows: 2 },
            { key: "weights", label: "Trọng số điểm", type: "object", fields: [
              { key: "hr", label: "HR", type: "number", step: 0.05, min: 0, max: 1 },
              { key: "tech_lead", label: "Tech Lead", type: "number", step: 0.05, min: 0, max: 1 },
              { key: "manager", label: "Manager", type: "number", step: 0.05, min: 0, max: 1 },
            ] },
          ] })) },
      ],
    },

    site: {
      title: "Giao diện và trang giới thiệu", kind: "object",
      fields: [
        { key: "brand", label: "Tên hệ thống" },
        { key: "logo_text", label: "Chữ trong logo", hint: "(1 đến 3 ký tự)" },
        { key: "tagline", label: "Khẩu hiệu (tiêu đề tab trình duyệt)" },
        { key: "theme", label: "Màu sắc", type: "object", fields: [
          { key: "ink", label: "Màu chủ đạo (nút, tiêu đề)", type: "color" },
          { key: "primary", label: "Màu nhấn (liên kết)", type: "color" },
          { key: "stage", label: "Nền phần mở đầu", type: "color" },
          { key: "bg", label: "Nền trang", type: "color" },
        ] },
        { key: "blocks", label: "Các khối của trang giới thiệu (thứ tự và ẩn/hiện)", type: "list", fixed: true, inline: true,
          itemTitle: (b) => BLOCK_NAMES[b.id] || b.id, fields: [{ key: "visible", label: "Hiển thị", type: "checkbox" }] },
        { key: "nav", label: "Thanh điều hướng", type: "object", fields: [
          { key: "process", label: "Mục Quy trình" }, { key: "panel", label: "Mục Hội đồng" }, { key: "rules", label: "Mục Cách chấm" },
          { key: "faq", label: "Mục Hỏi đáp" }, { key: "about", label: "Mục Giới thiệu" }, { key: "companies", label: "Mục Loại công ty" }, { key: "login", label: "Nút Đăng nhập" }, { key: "register", label: "Nút Tạo tài khoản" },
        ] },
        { key: "hero", label: "Phần mở đầu", type: "object", fields: [
          { key: "title", label: "Tiêu đề" }, { key: "lead", label: "Mô tả", type: "textarea", rows: 2 },
          { key: "cta_primary", label: "Nút chính" }, { key: "cta_secondary", label: "Nút phụ" }, { key: "live_label", label: "Nhãn đang phỏng vấn" },
        ] },
        { key: "dialogue", label: "Hội thoại chạy ở phần mở đầu", type: "list", addLabel: "Thêm lượt hỏi đáp",
          itemTitle: (d) => `${AGENT_OPTS.find((a) => a.value === d.agent)?.label}: ${(d.question || "").slice(0, 60)}`,
          newItem: () => ({ agent: "hr", question: "", answer: "" }),
          fields: [{ key: "agent", label: "Người hỏi", type: "select", options: AGENT_OPTS, required: true },
            { key: "question", label: "Câu hỏi", type: "textarea", rows: 2 }, { key: "answer", label: "Ứng viên trả lời", type: "textarea", rows: 2 }] },
        { key: "about", label: "Khối giới thiệu về hệ thống", type: "object", fields: [
          { key: "title", label: "Tiêu đề" }, { key: "text", label: "Nội dung (mỗi đoạn một dòng)", type: "textarea", rows: 6 },
          { key: "features", label: "Điểm nổi bật", type: "list", addLabel: "Thêm điểm nổi bật", itemTitle: (f) => f.title,
            newItem: () => ({ title: "", text: "" }), fields: [{ key: "title", label: "Tiêu đề" }, { key: "text", label: "Mô tả", type: "textarea", rows: 2 }] },
        ] },
        { key: "process", label: "Khối quy trình", type: "object", fields: [
          { key: "title", label: "Tiêu đề" },
          { key: "steps", label: "Các bước", type: "list", addLabel: "Thêm bước", itemTitle: (x) => x.title,
            newItem: () => ({ when: "", title: "", text: "" }),
            fields: [{ key: "when", label: "Thời điểm" }, { key: "title", label: "Tên bước" }, { key: "text", label: "Mô tả", type: "textarea", rows: 2 }] },
        ] },
        { key: "panel", label: "Khối hội đồng", type: "object", fields: [
          { key: "title", label: "Tiêu đề" }, { key: "subtitle", label: "Mô tả", type: "textarea", rows: 2 },
          { key: "roles", label: "Mô tả từng người", type: "object", fields: AGENT_OPTS.map((a) => ({ key: a.value, label: a.label, type: "object", fields: [
            { key: "assesses", label: "Đánh giá", type: "textarea", rows: 2 }, { key: "asks", label: "Thường hỏi", type: "textarea", rows: 2 }] })) },
        ] },
        { key: "rules", label: "Khối cách chấm điểm", type: "object", fields: [
          { key: "title", label: "Tiêu đề" }, { key: "subtitle", label: "Mô tả", type: "textarea", rows: 2 },
          { key: "marking", label: "Ví dụ chấm hai lần", type: "list", addLabel: "Thêm ô", itemTitle: (m) => m.label,
            newItem: () => ({ label: "", score: "", note: "" }),
            fields: [{ key: "label", label: "Nhãn" }, { key: "score", label: "Điểm" }, { key: "note", label: "Ghi chú" }] },
          { key: "items", label: "Điều kiện đạt", type: "list", addLabel: "Thêm điều kiện", itemTitle: (r) => r.rule,
            newItem: () => ({ rule: "", detail: "" }), fields: [{ key: "rule", label: "Điều kiện" }, { key: "detail", label: "Giải thích" }] },
        ] },
        { key: "companies", label: "Khối loại công ty", type: "object", fields: [
          { key: "title", label: "Tiêu đề" }, { key: "subtitle", label: "Mô tả", type: "textarea", rows: 2 },
          { key: "types", label: "Loại công ty", type: "list", addLabel: "Thêm loại", itemTitle: (t) => t.name || "(loại mới)",
            newItem: () => ({ id: "general", name: "", tagline: "", traits: [], agent: "hr", question: "" }), fields: [
              { key: "id", label: "Loại (lấy trọng số chấm)", type: "select", options: ct },
              { key: "name", label: "Tên hiển thị" }, { key: "tagline", label: "Mô tả ngắn" },
              { key: "traits", label: "Hội đồng chú ý (mỗi dòng một ý)", type: "lines" },
              { key: "agent", label: "Người hỏi câu ví dụ", type: "select", options: AGENT_OPTS },
              { key: "question", label: "Câu hỏi ví dụ", type: "textarea", rows: 2 },
            ] },
        ] },
        { key: "faq", label: "Khối hỏi đáp", type: "object", fields: [
          { key: "title", label: "Tiêu đề" },
          { key: "items", label: "Câu hỏi", type: "list", addLabel: "Thêm câu hỏi", itemTitle: (f) => f.q, newItem: () => ({ q: "", a: "" }),
            fields: [{ key: "q", label: "Câu hỏi" }, { key: "a", label: "Trả lời", type: "textarea", rows: 3 }] },
        ] },
        { key: "cta", label: "Khối kêu gọi cuối trang", type: "object", fields: [{ key: "title", label: "Tiêu đề" }, { key: "button", label: "Nút" }] },
        { key: "auth", label: "Trang đăng nhập và đăng ký", type: "object", fields: [
          { key: "title", label: "Tiêu đề bên trái" }, { key: "points", label: "Các ý (mỗi dòng một ý)", type: "lines", rows: 3 },
        ] },
        { key: "footer", label: "Chân trang", type: "object", fields: [{ key: "left", label: "Bên trái" }, { key: "right", label: "Bên phải" }] },
      ],
    },
  };
}
