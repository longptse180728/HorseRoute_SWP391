import React, { lazy, Suspense } from "react";
import ReactDOM from "react-dom/client";
import { QueryClientProvider } from "@tanstack/react-query";
import { createBrowserRouter, RouterProvider } from "react-router-dom";
import './components/ui/reset.css';
import App from "./App";
import UiProvider from "./app/providers/UiProvider";
import { AuthProvider } from "./app/providers/AuthProvider";
import { queryClient } from "./lib/queryClient";
import { applyThemeCssVariables } from "./styles/theme-tokens";
import "./styles/index.css";
import "./styles/feedback.css";

applyThemeCssVariables();

const PublicTrackingPage = lazy(() => import('./features/public-tracking/PublicTrackingPage'));
const router = createBrowserRouter([
  { path: '/tracking', element: <Suspense fallback={<div role="status">HorseRoute…</div>}><PublicTrackingPage /></Suspense> },
  { path: "*", element: <AuthProvider><App /></AuthProvider> },
]);

ReactDOM.createRoot(document.getElementById("root")!).render(
  <React.StrictMode>
    <UiProvider>
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>
    </UiProvider>
  </React.StrictMode>,
);
