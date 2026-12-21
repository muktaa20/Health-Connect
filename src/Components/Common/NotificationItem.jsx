import React from "react";
import { X, Check } from "lucide-react";
import { timeAgo } from "./useNotifications";
import "./NotificationItem.css";

// One notification row. Clicking it views it (marks read and opens its page);
// × clears it. Unread rows have a tinted background and a left accent bar.
const NotificationItem = ({ n, onView, onClear, onMarkRead, compact = false }) => (
  <li className={`notification-item__item ${n.read ? "notification-item__item--read" : "notification-item__item--unread"}`}>
    {!n.read && <span className="notification-item__unread-bar" aria-hidden="true" />}
    <div className="notification-item__row">
      <button onClick={() => onView(n)} className="notification-item__open-button" aria-label={`View: ${n.title}`}>
        <span className="notification-item__title-row">
          <span className={`notification-item__title ${n.read ? "notification-item__title--read" : "strong-text"}`}>{n.title}</span>
          <span className="notification-item__time">{timeAgo(n.created_at)}</span>
        </span>
        {n.body && <span className={`notification-item__body ${compact ? "notification-item__body--compact" : ""}`}>{n.body}</span>}
        {!compact && n.link && <span className="notification-item__view-details">View details →</span>}
      </button>
      <div className="notification-item__actions">
        <button
          onClick={() => onClear(n.id)}
          className="notification-item__remove-button"
          aria-label={`Clear: ${n.title}`}
          title="Clear"
        >
          <X size={16} />
        </button>
        {onMarkRead && !n.read && (
          <button
            onClick={() => onMarkRead(n.id)}
            className="notification-item__read-button"
            aria-label={`Mark as read: ${n.title}`}
            title="Mark as read"
          >
            <Check size={16} />
          </button>
        )}
      </div>
    </div>
  </li>
);

export default NotificationItem;
