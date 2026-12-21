import React, { useEffect, useState } from "react";
import { API_URL, authHeader } from "../../config";
import { Loading, LoadError } from "./States";
import "./SlotPicker.css";

const formatTime = (t) => {
  const [h, m] = t.split(":").map(Number);
  return new Date(2000, 0, 1, h, m).toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" });
};

const dayLabel = (date) => {
  const d = new Date(`${date}T00:00`);
  return {
    weekday: d.toLocaleDateString("en-US", { weekday: "short" }),
    day: d.getDate(),
    month: d.toLocaleDateString("en-US", { month: "short" }),
  };
};

// Shows the doctor's next 14 days, then the open time slots for the chosen day.
// Calls onChange({ date, time }) when a slot is picked, or onChange(null) when the day changes.
// `exclude` ({ date, time }) marks the patient's current slot when rescheduling.
// Change `refreshKey` to reload the slots, e.g. after a booking fails because a slot was taken.
// `renderFullDay(date)` can show something (e.g. a waitlist button) on a fully booked working day.
const SlotPicker = ({ doctorId, value, onChange, exclude, refreshKey, renderFullDay }) => {
  const [days, setDays] = useState(null);
  const [error, setError] = useState("");
  const [selectedDate, setSelectedDate] = useState(null);
  const [attempt, setAttempt] = useState(0); // bump to try loading again

  useEffect(() => {
    setError("");
    fetch(`${API_URL}/doctors/${doctorId}/slots?days=14`, { headers: authHeader() })
      .then((res) => (res.ok ? res.json() : Promise.reject()))
      .then((data) => {
        setDays(data);
        // Keep the chosen day if it still has slots, otherwise jump to the first day with an open slot.
        setSelectedDate((current) => {
          if (current && data.some((d) => d.date === current && d.working)) return current;
          return data.find((d) => d.slots.some((s) => s.available))?.date ?? null;
        });
      })
      .catch(() => setError("Could not load available times."));
  }, [doctorId, refreshKey, attempt]);

  if (error) return <LoadError title={error} onRetry={() => setAttempt((n) => n + 1)} />;
  if (!days) return <Loading label="Finding free times…" />;

  const day = days.find((d) => d.date === selectedDate);
  const openCount = (d) => d.slots.filter((s) => s.available).length;

  return (
    <div>
      <div className="slot-picker__days">
        {days.map((d) => {
          const { weekday, day: num, month } = dayLabel(d.date);
          const open = openCount(d);
          const active = d.date === selectedDate;
          return (
            <button
              key={d.date}
              type="button"
              disabled={!d.working}
              onClick={() => {
                setSelectedDate(d.date);
                if (value?.date !== d.date) onChange(null);
              }}
              className={`slot-picker__day ${
                active
                  ? "slot-picker__choice--selected"
                  : d.working
                  ? "slot-picker__choice--available"
                  : "slot-picker__day--closed"
              }`}
              title={d.working ? `${open} open slot${open === 1 ? "" : "s"}` : "Not working this day"}
            >
              <div className="slot-picker__day-label">{weekday}</div>
              <div className="slot-picker__day-number">{num}</div>
              <div className="slot-picker__day-label">{d.working ? month : "Off"}</div>
            </button>
          );
        })}
      </div>

      <div className="slot-picker__times">
        {!day ? (
          <p className="text-muted">No open slots in the next two weeks.</p>
        ) : openCount(day) === 0 ? (
          <div>
            <p className="text-muted">No open slots on this day. Try another day.</p>
            {renderFullDay && day.slots.length > 0 && renderFullDay(day.date)}
          </div>
        ) : (
          <div className="slot-picker__time-grid">
            {day.slots.map((s) => {
              const isCurrent = exclude?.date === day.date && exclude?.time === s.time;
              const chosen = value?.date === day.date && value?.time === s.time;
              return (
                <button
                  key={s.time}
                  type="button"
                  disabled={!s.available}
                  onClick={() => onChange({ date: day.date, time: s.time })}
                  className={`slot-picker__time ${
                    chosen
                      ? "slot-picker__choice--selected"
                      : s.available
                      ? "slot-picker__choice--available"
                      : "slot-picker__time--taken"
                  }`}
                  title={isCurrent ? "Your current time" : s.available ? "" : "Not available"}
                >
                  {formatTime(s.time)}
                  {isCurrent && <span className="slot-picker__time-current">current</span>}
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};

export default SlotPicker;
