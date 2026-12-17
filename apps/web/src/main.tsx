import { lazy, Suspense } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, Navigate, Route, Routes } from "react-router-dom";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { About, Home } from "./home";
import { CheckInPage, PatientHome, PatientStatus } from "./patient";
import { Busy, Footer, Header, Offline, SectionHead } from "./ui";
import { RequestError } from "./api";
import "./styles.css";

const client = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 1000,
      retry: (count, error) =>
        !(error instanceof RequestError && error.status < 500) && count < 2,
      refetchOnReconnect: true,
    },
  },
});
const StaffLogin = lazy(() =>
  import("./staff").then((module) => ({ default: module.StaffLogin })),
);
const StaffShell = lazy(() =>
  import("./staff").then((module) => ({ default: module.StaffShell })),
);
const StaffPage = lazy(() =>
  import("./staff").then((module) => ({ default: module.StaffPage })),
);
const Simulation = lazy(() =>
  import("./simulation").then((module) => ({ default: module.Simulation })),
);
function App() {
  return (
    <>
      <a className="skip" href="#main">
        Skip to content
      </a>
      <Header />
      <Offline />
      <main id="main" tabIndex={-1}>
        <Suspense
          fallback={
            <div className="wrap page">
              <Busy />
            </div>
          }
        >
          <Routes>
            <Route path="/" element={<Home />} />
            <Route path="/about" element={<About />} />
            <Route path="/patient" element={<PatientHome />} />
            <Route path="/patient/check-in" element={<CheckInPage />} />
            <Route path="/patient/status" element={<PatientStatus />} />
            <Route
              path="/patient/notifications"
              element={<PatientStatus notificationsOnly />}
            />
            <Route path="/simulation" element={<Simulation />} />
            <Route path="/staff/login" element={<StaffLogin />} />
            <Route element={<StaffShell />}>
              <Route
                path="/staff"
                element={<Navigate to="/staff/dashboard" replace />}
              />
              {["dashboard", "queue", "doctors", "seating", "analytics"].map(
                (name) => (
                  <Route
                    key={name}
                    path={"/staff/" + name}
                    element={<StaffPage page={name} />}
                  />
                ),
              )}
              <Route path="/staff/walk-in" element={<CheckInPage assisted />} />
              <Route
                path="/admin"
                element={<Navigate to="/admin/settings" replace />}
              />
              <Route
                path="/admin/settings"
                element={<StaffPage page="settings" />}
              />
              <Route path="/admin/audit" element={<StaffPage page="audit" />} />
            </Route>
            <Route
              path="*"
              element={
                <div className="wrap page">
                  <SectionHead title="This page could not be found.">
                    Use the main navigation to find your queue or open the
                    simulation.
                  </SectionHead>
                  <Link className="button primary" to="/">
                    Return home
                  </Link>
                </div>
              }
            />
          </Routes>
        </Suspense>
      </main>
      <Footer />
    </>
  );
}
createRoot(document.getElementById("root")!).render(
  <QueryClientProvider client={client}>
    <BrowserRouter>
      <App />
    </BrowserRouter>
  </QueryClientProvider>,
);
if (import.meta.env.PROD && "serviceWorker" in navigator)
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {});
  });
