import React, { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { Bell } from "lucide-react";
import useNotifications from "../Common/useNotifications";
import NotificationItem from "../Common/NotificationItem";
import { Loading, Empty, LoadError } from "../Common/States";
import "./Notifications.css";

// Every saved notification (the newest 100), with view, clear, mark as read,
// mark all as read and clear all.
const Notifications = () => {
  const navigate = useNavigate();
  const { unread, items, loaded, failed, load, markRead, clear, clearAll } = useNotifications({ all: true });
  const [filter, setFilter] = useState("all"); // or "unread"

  useEffect(() => {
    if (!localStorage.getItem("token")) navigate("/signin");
  }, [navigate]);

  const view = (n) => {
    if (!n.read) markRead(n.id);
    if (n.link) navigate(n.link);
  };

  const confirmClearAll = () => {
    if (window.confirm(`Clear all ${items.length} notifications? This can't be undone.`)) clearAll();
  };

  const shown = filter === "unread" ? items.filter((n) => !n.read) : items;

  return (
    <div className="page-container-narrow">
      <div className="notifications__header">
        <h2 className="page-title-bold">Notifications</h2>
        <div className="notifications__header-actions">
          <button onClick={() => markRead()} disabled={!unread} className="link-action">
            Mark all as read
          </button>
          <button onClick={confirmClearAll} disabled={!items.length} className="notifications__clear-all-button">
            Clear all
          </button>
        </div>
      </div>

      <div className="notifications__filters" role="tablist">
        {[
          ["all", `All (${items.length})`],
          ["unread", `Unread (${unread})`],
        ].map(([key, label]) => (
          <button
            key={key}
            role="tab"
            aria-selected={filter === key}
            onClick={() => setFilter(key)}
            className={`notifications__filter ${filter === key ? "notifications__filter--active" : "notifications__filter--inactive"}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div className="notifications__box">
        {!loaded ? (
          <Loading label="Checking for news…" />
        ) : failed && items.length === 0 ? (
          <LoadError onRetry={load} />
        ) : shown.length === 0 ? (
          <Empty icon={Bell} title={filter === "unread" ? "Nothing unread" : "You're all caught up"}>
            Booking updates and reminders appear here.
          </Empty>
        ) : (
          <ul className="notifications__list">
            {shown.map((n) => (
              <NotificationItem key={n.id} n={n} onView={view} onClear={clear} onMarkRead={markRead} />
            ))}
          </ul>
        )}
      </div>
      <p className="notifications__footnote">We keep your latest 100 notifications.</p>
    </div>
  );
};

export default Notifications;
