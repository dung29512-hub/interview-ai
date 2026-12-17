"""
Cấu hình nghiệp vụ: 3 agent của hội đồng, vị trí ứng tuyển (kèm khung năng lực),
cấp độ ứng tuyển và loại hình công ty.
"""

AGENTS = [
    {
        "key": "hr",
        "name": "Chị Mai",
        "title": "HR",
        "self": "chị",
        "focus": (
            "Đánh giá kỹ năng giao tiếp, thái độ, động lực ứng tuyển, khả năng thích nghi và mức độ phù hợp văn hoá. "
            "Chú ý phát hiện câu trả lời chung chung, thiếu trung thực hoặc mâu thuẫn với CV và hỏi lại để làm rõ."
        ),
        "criteria": ["Giao tiếp", "Thái độ và động lực", "Phù hợp văn hoá"],
        "weight": 0.3,
        # Luật hỏi sâu: hỏi sâu khi LLM thấy cần VÀ điểm câu trả lời <= max_score
        "followup_policy": {"max_score": 5, "probe_mid": False},
    },
    {
        "key": "tech_lead",
        "name": "Anh Daniel",
        "title": "Tech Lead",
        "self": "anh",
        "focus": (
            "Đánh giá chuyên môn dựa trên CV, JD và khung năng lực của vị trí. Hỏi vào dự án và công nghệ ứng viên ghi trong CV, "
            "có cả tình huống debug, API, cơ sở dữ liệu, Git, framework. Hỏi sâu bằng 'vì sao', 'nếu... thì sao' để phân biệt "
            "ứng viên hiểu bản chất với ứng viên học thuộc."
        ),
        "criteria": ["Kiến thức chuyên môn", "Kinh nghiệm dự án", "Tư duy kỹ thuật"],
        "weight": 0.4,
        # Tech Lead hỏi sâu chủ động hơn: cả khi câu trả lời "đúng một nửa" (4-6 điểm)
        "followup_policy": {"max_score": 7, "probe_mid": True},
    },
    {
        "key": "manager",
        "name": "Chị Emily",
        "title": "Manager",
        "self": "chị",
        "focus": (
            "Đưa tình huống thực tế trong doanh nghiệp: trễ deadline, áp lực công việc, mâu thuẫn trong nhóm, khách hàng đổi yêu cầu, "
            "nhiều việc gấp cùng lúc, phải học công nghệ mới trong thời gian ngắn. Đánh giá tư duy ưu tiên và trách nhiệm cá nhân."
        ),
        "criteria": ["Giải quyết vấn đề", "Làm việc nhóm", "Tinh thần trách nhiệm"],
        "weight": 0.3,
        "followup_policy": {"max_score": 5, "probe_mid": False},
    },
]
AGENT_BY_KEY = {a["key"]: a for a in AGENTS}

# ---------------------------------------------------------------- Loại câu hỏi của từng agent
# Mỗi câu hỏi chính chọn MỘT loại chưa dùng, phù hợp nhất với phần tự giới thiệu, CV, JD và diễn biến buổi
QUESTION_TYPES = {
    "hr": [
        "Hỏi sâu vào điều ứng viên nói trong phần tự giới thiệu",
        "Động lực ứng tuyển và mục tiêu nghề nghiệp",
        "Ngoại ngữ và chứng chỉ ghi trong CV (mức độ thật, dùng vào việc gì)",
        "Hành vi: làm việc nhóm, nhận góp ý, thích nghi (trả lời theo STAR)",
        "Kỳ vọng và phù hợp văn hoá: lương, thời gian làm việc, môi trường",
        "Yêu cầu riêng của công ty trong JD (thời gian bắt đầu, làm thêm giờ, onsite, cam kết...)",
    ],
    "tech_lead": [
        "Dự án cụ thể trong CV: vai trò, quyết định kỹ thuật, khó khăn",
        "Kỹ năng ghi trong CV nhưng thiếu minh chứng (kiểm chứng)",
        "Yêu cầu kỹ thuật BẮT BUỘC trong JD",
        "Tình huống debug / xử lý sự cố",
        "Kiến thức nền tảng theo khung năng lực của vị trí",
        "Chứng chỉ kỹ thuật trong CV (nếu có): áp dụng vào thực tế ra sao",
    ],
    "manager": [
        "Tình huống trễ deadline / áp lực công việc",
        "Mâu thuẫn trong nhóm",
        "Khách hàng đổi yêu cầu",
        "Ưu tiên công việc và trách nhiệm cá nhân",
        "Yêu cầu riêng của công ty/loại hình công ty (quy trình, làm việc với khách hàng, đối tác nước ngoài...)",
        "Phải học công nghệ mới trong thời gian ngắn",
    ],
}
ALL_CRITERIA = [(a["key"], c) for a in AGENTS for c in a["criteria"]]

# ---------------------------------------------------------------- Cấp độ ứng tuyển
LEVELS = {
    "intern": {"name": "Intern", "rank": 1, "pass_score": 6.0, "extra_seconds": 60, "github_required": False,
               "difficulty": "cơ bản: khái niệm nền tảng, dự án học tập, tiềm năng học hỏi"},
    "fresher": {"name": "Fresher", "rank": 2, "pass_score": 6.5, "extra_seconds": 0, "github_required": False,
                "difficulty": "cơ bản đến trung bình: áp dụng kiến thức vào bài toán thực tế"},
    "junior": {"name": "Junior", "rank": 3, "pass_score": 7.0, "extra_seconds": 0, "github_required": False,
               "difficulty": "trung bình đến nâng cao: kinh nghiệm thực tế, tối ưu, đánh đổi kỹ thuật"},
}

# ---------------------------------------------------------------- Loại hình công ty
# Ảnh hưởng: cách hỏi của HR/Manager và trọng số 3 thành viên
COMPANY_TYPES = {
    "general": {"name": "Công ty Việt Nam – chung", "name_en": "Vietnamese company – general", "focus": "môi trường doanh nghiệp CNTT phổ biến",
                "weights": {"hr": 0.3, "tech_lead": 0.4, "manager": 0.3}},
    "startup": {"name": "Công ty Việt Nam – Startup", "name_en": "Vietnamese company – Startup", "focus": "đa năng, tự học nhanh, chủ động, chịu được thay đổi liên tục và áp lực",
                "weights": {"hr": 0.3, "tech_lead": 0.4, "manager": 0.3}},
    "outsource": {"name": "Công ty Việt Nam – Outsourcing (gia công)", "name_en": "Vietnamese company – Outsourcing", "focus": "tuân thủ quy trình, đúng deadline, làm việc với khách hàng, tiếng Anh",
                  "weights": {"hr": 0.25, "tech_lead": 0.4, "manager": 0.35}},
    "product": {"name": "Công ty Việt Nam – Product", "name_en": "Vietnamese company – Product", "focus": "tư duy sản phẩm, chất lượng code, trải nghiệm người dùng, gắn bó lâu dài",
                "weights": {"hr": 0.25, "tech_lead": 0.45, "manager": 0.3}},
    "foreign": {"name": "Công ty nước ngoài (phỏng vấn tiếng Anh)", "name_en": "Foreign company", "focus": "tiếng Anh, chủ động trao đổi, làm việc đa văn hoá, quy trình chuẩn",
                "weights": {"hr": 0.35, "tech_lead": 0.35, "manager": 0.3}},
}

# ---------------------------------------------------------------- Vị trí + khung năng lực
POSITIONS = [
    {
        "id": "frontend",
        "name": "Frontend Developer (React)",
        "coding_lang": "JavaScript",
        "competencies": ["HTML/CSS và responsive", "JavaScript ES6+ và bất đồng bộ", "React: component, state, hooks",
                         "Gọi API và xử lý lỗi", "Tối ưu hiệu năng giao diện", "Git và làm việc nhóm"],
        "jd": ("Lập trình viên Frontend ReactJS.\n- Xây dựng giao diện với ReactJS, HTML, CSS, JavaScript (ES6+)\n"
               "- Gọi REST API, quản lý state (hooks, Context hoặc Redux)\n- Sử dụng Git, làm việc theo nhóm\n"
               "- Ưu tiên: TypeScript, Tailwind, có dự án cá nhân\n- Tinh thần học hỏi, chủ động, giao tiếp tốt"),
    },
    {
        "id": "backend",
        "name": "Backend Developer (Python/Node.js)",
        "coding_lang": "Python hoặc JavaScript",
        "competencies": ["HTTP và REST API", "Cơ sở dữ liệu, SQL, index", "Xác thực, phân quyền, bảo mật cơ bản",
                         "Xử lý lỗi và logging", "Hiệu năng và cache", "Git và kiểm thử"],
        "jd": ("Lập trình viên Backend.\n- Xây dựng REST API với Python (FastAPI/Django) hoặc Node.js (Express)\n"
               "- Làm việc với MySQL/PostgreSQL, viết truy vấn SQL\n- Hiểu HTTP, xác thực (JWT), cấu trúc dự án\n"
               "- Ưu tiên: Docker, Redis, unit test\n- Chủ động, chịu khó tìm hiểu"),
    },
    {
        "id": "fullstack",
        "name": "Fullstack Developer",
        "coding_lang": "JavaScript",
        "pool": ["frontend", "backend"],  # dùng chung câu hỏi của frontend + backend
        "competencies": ["React và giao diện", "REST API và HTTP", "Cơ sở dữ liệu", "Xác thực, bảo mật cơ bản",
                         "Triển khai ứng dụng", "Git và làm việc nhóm"],
        "jd": ("Lập trình viên Fullstack.\n- Phát triển cả giao diện (React) và API (Node.js/Python)\n"
               "- Thiết kế cơ sở dữ liệu, viết SQL\n- Triển khai ứng dụng lên server/cloud\n- Git, làm việc nhóm, chủ động"),
    },
    {
        "id": "tester",
        "name": "Tester / QA",
        "coding_lang": "test case (bảng hoặc gạch đầu dòng)",
        "competencies": ["Quy trình và các loại kiểm thử", "Thiết kế test case (phân vùng, giá trị biên)", "Báo cáo bug",
                         "Kiểm thử API (Postman)", "SQL cơ bản", "Kiểm thử tự động"],
        "jd": ("Kiểm thử viên phần mềm.\n- Hiểu quy trình kiểm thử, viết test case, báo cáo bug\n"
               "- Kiểm thử chức năng web/mobile, kiểm thử API với Postman\n- Biết SQL cơ bản\n"
               "- Ưu tiên: kiểm thử tự động (Selenium, Playwright)\n- Cẩn thận, tỉ mỉ, giao tiếp tốt"),
    },
    {
        "id": "mobile",
        "name": "Mobile Developer (Android)",
        "coding_lang": "Kotlin hoặc Java",
        "competencies": ["Vòng đời Activity/Fragment", "Giao diện: RecyclerView hoặc Compose", "Gọi API và xử lý bất đồng bộ",
                         "Lưu trữ dữ liệu (Room, SharedPreferences)", "Kiến trúc MVVM", "Hiệu năng và bộ nhớ"],
        "jd": ("Lập trình viên Android.\n- Lập trình Android với Kotlin hoặc Java\n- Hiểu Activity, Fragment, vòng đời ứng dụng\n"
               "- Gọi API (Retrofit), lưu dữ liệu (Room/SQLite, Firebase)\n- Ưu tiên: MVVM, Jetpack Compose\n- Ham học hỏi, làm việc nhóm tốt"),
    },
    {
        "id": "devops",
        "name": "DevOps Engineer",
        "coding_lang": "Bash, Dockerfile hoặc YAML",
        "competencies": ["Linux và shell", "Docker và container", "CI/CD", "Mạng cơ bản: DNS, HTTP, port",
                         "Cloud cơ bản", "Giám sát và log"],
        "jd": ("Kỹ sư DevOps.\n- Quản trị Linux, viết shell script\n- Đóng gói ứng dụng bằng Docker\n"
               "- Xây dựng pipeline CI/CD (GitHub Actions, GitLab CI)\n- Hiểu mạng cơ bản, cloud (AWS/GCP/Azure)\n- Cẩn thận, có trách nhiệm"),
    },
]
POSITION_BY_ID = {p["id"]: p for p in POSITIONS}

LANGUAGES = {"vi": "tiếng Việt", "en": "English"}


def language_for(company_type: str) -> str:
    """Công ty nước ngoài phỏng vấn bằng tiếng Anh, công ty Việt Nam bằng tiếng Việt."""
    return "en" if company_type == "foreign" else "vi"
