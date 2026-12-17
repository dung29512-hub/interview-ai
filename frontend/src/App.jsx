import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation, useNavigate } from "react-router-dom";
import api from "./api.js";
import Login from "./pages/Login.jsx";
import NewInterview from "./pages/NewInterview.jsx";
import InterviewRoom from "./pages/InterviewRoom.jsx";
import Report from "./pages/Report.jsx";
import History from "./pages/History.jsx";
import Improve from "./pages/Improve.jsx";
import { ForgotPassword, ResetPassword, VerifyBanner, VerifyEmail } from "./pages/AuthPages.jsx";
import Home from "./pages/Home.jsx";
import Landing from "./pages/Landing.jsx";
import Admin from "./admin/Admin.jsx";
import Account from "./pages/Account.jsx";
import TopBar from "./components/TopBar.jsx";
import CVs from "./pages/CVs.jsx";
import { Companies, CompanyDetail } from "./pages/Companies.jsx";
import { ShowcaseList, ShowcasePlayer } from "./pages/Showcase.jsx";

const AuthContext = createContext(null);
export const useAuth = () => useContext(AuthContext);

function RequireAuth({ children }) {
  const { user, loading } = useAuth();
  const location = useLocation();
  if (loading) return <div className="page center muted">Đang tải…</div>;
  if (!user) return <Navigate to="/login" state={{ from: location.pathname }} replace />;
  return children;
}

// Thanh menu chung; trang chủ tự vẽ thanh menu kèm các mục giới thiệu.
// Ẩn ở trang đăng nhập, trang quản trị (có thanh bên riêng), phòng phỏng vấn và trình phát buổi mẫu.
const NO_BAR = [/^\/$/, /^\/login/, /^\/forgot-password/, /^\/reset-password/, /^\/verify-email/, /^\/admin/, /^\/interview\//, /^\/showcase\/.+/];

function NavBar() {
  const { pathname } = useLocation();
  if (NO_BAR.some((r) => r.test(pathname))) return null;
  return <TopBar />;
}

export default function App() {
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();

  useEffect(() => {
    if (!localStorage.getItem("token")) {
      setLoading(false);
      return;
    }
    api.get("/auth/me")
      .then((r) => setUser(r.data))
      .catch(() => localStorage.removeItem("token"))
      .finally(() => setLoading(false));
  }, []);

  const login = (token, u) => {
    localStorage.setItem("token", token);
    setUser(u);
  };

  const refresh = useCallback(() => api.get("/auth/me").then((r) => setUser(r.data)).catch(() => {}), []);

  const logout = async () => {
    try {
      await api.post("/auth/logout");
    } catch {
      /* bỏ qua */
    }
    localStorage.removeItem("token");
    setUser(null);
    navigate("/");
  };

  return (
    <AuthContext.Provider value={{ user, loading, login, logout, refresh, setUser }}>
      <NavBar />
      <VerifyBanner />
      <Routes>
        <Route path="/login" element={<Login />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<ResetPassword />} />
        <Route path="/verify-email" element={<VerifyEmail />} />
        <Route path="/" element={loading ? <div className="page center muted">Đang tải…</div> : <Landing />} />
        <Route path="/gioi-thieu" element={<Navigate to="/" replace />} />
        <Route path="/tong-quan" element={<RequireAuth><Home /></RequireAuth>} />
        <Route path="/admin" element={<RequireAuth><Admin /></RequireAuth>} />
        <Route path="/admin/:section" element={<RequireAuth><Admin /></RequireAuth>} />
        <Route path="/new" element={<RequireAuth><NewInterview /></RequireAuth>} />
        <Route path="/cvs" element={<RequireAuth><CVs /></RequireAuth>} />
        <Route path="/companies" element={<RequireAuth><Companies /></RequireAuth>} />
        <Route path="/companies/:id" element={<RequireAuth><CompanyDetail /></RequireAuth>} />
        <Route path="/showcase" element={<RequireAuth><ShowcaseList /></RequireAuth>} />
        <Route path="/showcase/:id" element={<RequireAuth><ShowcasePlayer /></RequireAuth>} />
        <Route path="/interview/:id" element={<RequireAuth><InterviewRoom /></RequireAuth>} />
        <Route path="/report/:id" element={<RequireAuth><Report /></RequireAuth>} />
        <Route path="/history" element={<RequireAuth><History /></RequireAuth>} />
        <Route path="/improve" element={<RequireAuth><Improve /></RequireAuth>} />
        <Route path="/account" element={<RequireAuth><Account /></RequireAuth>} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </AuthContext.Provider>
  );
}
