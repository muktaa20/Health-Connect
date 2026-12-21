import React, { useEffect, useRef, useState } from "react";
import { Bell } from "lucide-react";
import { useNavigate } from "react-router-dom";
import useNotifications from "./useNotifications";
import NotificationItem from "./NotificationItem";
import { Loading, Empty, LoadError } from "./States";
import "./NotificationBell.css";

const SHOWN = 5; // the dropdown shows the latest few; "View all" opens the full page

// The bell in the navbar: unread count and the latest notifications, with
// mark all as read, clear one, clear all and view all.
const NotificationBell = () => {
  const { unread, items, loaded, failed, load, markRead, clear, clearAll } = useNotifications();
  const [open, setOpen] = useState(false);
  const navigate = useNavigate();
  const ref = useRef(null);

  // Close when clicking outside or pressing Escape.
  useEffect(() => {
    if (!open) return;
    const onClick = (e) => ref.current && !ref.current.contains(e.target) && setOpen(false);
    const onKey = (e) => e.key === "Escape" && setOpen(false);
    document.addEventListener("mousedown", onClick);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onClick);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const view = (n) => {
    if (!n.read) markRead(n.id);
    setOpen(false);
    if (n.link) navigate(n.link);
  };

  return (
    <div className="notification-bell__bell" ref={ref}>
      <button
        type="button"
        onClick={() => {
          setOpen(!open);
          if (!open) load();
        }}
        className="notification-bell__bell-button"
        aria-label={unread ? `Notifications, ${unread} unread` : "Notifications"}
        aria-expanded={open}
      >
        <Bell size={22} />
        {unread > 0 && (
          <span className="notification-bell__badge">
            {unread > 9 ? "9+" : unread}
          </span>
        )}
      </button>

      {open && (
        <div className="notification-bell__panel">
          <div className="notification-bell__panel-header">
            <span className="notification-bell__panel-title">Notifications</span>
            <div className="notification-bell__panel-actions">
              <button onClick={() => markRead()} disabled={!unread} className="link-action">
                Mark all as read
              </button>
              <button onClick={clearAll} disabled={!items.length} className="notification-bell__clear-all-button">
                Clear all
              </button>
            </div>
          </div>

          {!loaded ? (
            <Loading />
          ) : items.length === 0 ? (
            failed ? <LoadError onRetry={load} /> : <Empty icon={Bell} title="You're all caught up" />
          ) : (
            <ul className="notification-bell__list">
              {items.slice(0, SHOWN).map((n) => (
                <NotificationItem key={n.id} n={n} onView={view} onClear={clear} compact />
              ))}
            </ul>
          )}

          <button
            onClick={() => {
              setOpen(false);
              navigate("/notifications");
            }}
            className="notification-bell__view-all-button"
          >
            View all
          </button>
        </div>
      )}
    </div>
  );
};

export default NotificationBell;
