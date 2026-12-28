import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Navigate, Route, Routes } from "react-router-dom";
import App from "./App";
import { AuthProvider } from "./auth/AuthContext";
import { ProtectedRoute } from "./components/auth/ProtectedRoute";
import { AuthCallbackPage } from "./pages/AuthCallbackPage";
import { ForgotPasswordPage } from "./pages/ForgotPasswordPage";
import { LoginPage } from "./pages/LoginPage";
import { ResetPasswordPage } from "./pages/ResetPasswordPage";
import { SignupPage } from "./pages/SignupPage";
import { SeoHead } from "./seo/SeoHead";
import { bootstrapNative } from "./native/bootstrap";
import "./styles/app.css";

const storedTheme = localStorage.getItem("vibeprompt_theme");
document.documentElement.setAttribute(
  "data-theme",
  storedTheme === "light" ? "light" : "dark",
);

void bootstrapNative();

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      <SeoHead />
      <AuthProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/auth/callback" element={<AuthCallbackPage />} />
          <Route path="/forgot-password" element={<ForgotPasswordPage />} />
          <Route path="/auth/reset-password" element={<ResetPasswordPage />} />
          <Route
            path="/*"
            element={
              <ProtectedRoute requireAuth={false}>
                <App />
              </ProtectedRoute>
            }
          />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </AuthProvider>
    </BrowserRouter>
  </StrictMode>
);
