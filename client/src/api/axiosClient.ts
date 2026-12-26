/**
 * PURPOSE: One configured Axios instance used everywhere in the app,
 * with an interceptor that transparently refreshes an expired access
 * token and retries the original request.
 *
 * WHY withCredentials: true
 * Access/refresh tokens live in httpOnly cookies (set by the API), not
 * in JS-readable storage (see server auth.middleware.ts comment on why).
 * `withCredentials` tells the browser to actually send those cookies on
 * cross-origin requests to the API.
 *
 * WHY A RESPONSE INTERCEPTOR FOR 401s (instead of the user hitting
 * "please log in again" on every access-token expiry)
 * Access tokens expire every 15 minutes by design (short blast radius,
 * see server-side comment). Without silent refresh, users would be
 * logged out mid-session every 15 minutes, which is a bad UX -- the
 * refresh token exists specifically so this can happen invisibly.
 */
import axios from 'axios';

export const api = axios.create({
  baseURL: import.meta.env.VITE_API_URL ? `${import.meta.env.VITE_API_URL}/api` : '/api',
  withCredentials: true,
});

let isRefreshing = false;
let pendingQueue: Array<{ resolve: () => void; reject: (err: unknown) => void }> = [];

const NO_REFRESH_PATHS = ['/auth/login', '/auth/register', '/auth/refresh', '/auth/logout'];

function shouldSkipRefresh(url?: string): boolean {
  if (!url) return false;
  return NO_REFRESH_PATHS.some((path) => url.includes(path));
}

api.interceptors.response.use(
  (response) => response,
  async (error) => {
    const originalRequest = error.config;
    if (error.response?.status === 401 && originalRequest && !originalRequest._retry && !shouldSkipRefresh(originalRequest.url)) {
      originalRequest._retry = true;

      if (isRefreshing) {
        // A refresh is already in flight -- queue this request to retry
        // once it resolves, instead of firing N parallel refresh calls.
        return new Promise((resolve, reject) => {
          pendingQueue.push({
            resolve: () => resolve(api(originalRequest)),
            reject,
          });
        });
      }

      isRefreshing = true;
      try {
        await api.post('/auth/refresh');
        pendingQueue.forEach(({ resolve }) => resolve());
        pendingQueue = [];
        return api(originalRequest);
      } catch (refreshError) {
        pendingQueue.forEach(({ reject }) => reject(refreshError));
        pendingQueue = [];
        const isAuthMe = originalRequest.url?.includes('/auth/me');
        const onAuthPage = window.location.pathname === '/login' || window.location.pathname === '/register';
        if (!isAuthMe && !onAuthPage) {
          window.location.href = '/login';
        }
        return Promise.reject(refreshError);
      } finally {
        isRefreshing = false;
      }
    }
    return Promise.reject(error);
  }
);
