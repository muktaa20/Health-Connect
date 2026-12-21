import { useCallback, useEffect, useState } from "react";
import { API_URL } from "../../config";

const POLL_MS = 60 * 1000;
const headers = () => ({ "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token")}` });
const call = (path, method = "GET", body) =>
  fetch(`${API_URL}${path}`, { method, headers: headers(), body: body && JSON.stringify(body) });

// Notifications plus the actions on them, shared by the navbar bell and the Notifications page.
// all=true loads every saved notification instead of the latest 30.
export default function useNotifications({ all = false } = {}) {
  const [data, setData] = useState({ unread: 0, total: 0, items: [] });
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false); // the latest load didn't work

  const load = useCallback(() => {
    if (!localStorage.getItem("token")) return;
    call(`/notifications${all ? "?all=1" : ""}`)
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d) => {
        setData(d);
        setFailed(false);
      })
      .catch(() => setFailed(true))
      .finally(() => setLoaded(true));
  }, [all]);

  // Refresh every minute, when the tab regains focus, and when another view changes them.
  useEffect(() => {
    load();
    const t = setInterval(load, POLL_MS);
    window.addEventListener("focus", load);
    window.addEventListener("notifications-changed", load);
    return () => {
      clearInterval(t);
      window.removeEventListener("focus", load);
      window.removeEventListener("notifications-changed", load);
    };
  }, [load]);

  // Updates the screen straight away, then tells the server and the other views.
  const changed = (request) =>
    request.catch(() => {}).finally(() => window.dispatchEvent(new Event("notifications-changed")));

  const markRead = (id) => {
    setData((d) => ({
      ...d,
      unread: id ? d.unread - (d.items.some((n) => n.id === id && !n.read) ? 1 : 0) : 0,
      items: d.items.map((n) => (!id || n.id === id ? { ...n, read: true } : n)),
    }));
    changed(call("/notifications/read", "POST", id ? { id } : {}));
  };

  const clear = (id) => {
    setData((d) => {
      const gone = d.items.find((n) => n.id === id);
      return {
        unread: d.unread - (gone && !gone.read ? 1 : 0),
        total: d.total - 1,
        items: d.items.filter((n) => n.id !== id),
      };
    });
    changed(call(`/notifications/${id}`, "DELETE"));
  };

  const clearAll = () => {
    setData({ unread: 0, total: 0, items: [] });
    changed(call("/notifications", "DELETE"));
  };

  return { ...data, loaded, failed, load, markRead, clear, clearAll };
}

export const timeAgo = (iso) => {
  const mins = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.round(mins / 60);
  if (hrs < 24) return `${hrs}h ago`;
  const days = Math.round(hrs / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short" });
};
