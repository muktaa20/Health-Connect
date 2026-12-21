import React, { useState } from "react";
import { Loading } from "./States";
import "./AdminDashboard.css";

const BOOKED = "var(--primary-600)";
const CANCELLED = "var(--neutral-400)";
const VIDEO = "var(--neutral-700)";

const Tile = ({ label, value, hint }) => (
  <div className="card">
    <p className="small-muted">{label}</p>
    <p className="admin-dashboard__tile-value">{value}</p>
    {hint && <p className="admin-dashboard__tile-hint">{hint}</p>}
  </div>
);

const shortDate = (ymd) =>
  new Date(`${ymd}T00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

// Stacked bars per day: booked (blue) under cancelled (amber), 2px gap between.
const DailyChart = ({ days, today }) => {
  const [hover, setHover] = useState(null);
  const [asTable, setAsTable] = useState(false);
  const max = Math.max(1, ...days.map((d) => d.booked + d.cancelled));
  const H = 160;

  return (
    <div className="card">
      <div className="admin-dashboard__chart-header">
        <h3 className="item-title">Appointments per day</h3>
        <div className="admin-dashboard__legend">
          <span className="admin-dashboard__legend-item">
            <span className="admin-dashboard__legend-swatch" style={{ background: BOOKED }} /> Booked
          </span>
          <span className="admin-dashboard__legend-item">
            <span className="admin-dashboard__legend-swatch" style={{ background: CANCELLED }} /> Cancelled
          </span>
          <button onClick={() => setAsTable((t) => !t)} className="admin-dashboard__toggle-table-button">
            {asTable ? "Show chart" : "Show table"}
          </button>
        </div>
      </div>

      {asTable ? (
        <div className="admin-dashboard__table-scroll">
          <table className="admin-dashboard__table">
            <thead className="admin-dashboard__table-head">
              <tr><th className="admin-dashboard__table-header-cell">Date</th><th>Booked</th><th>Cancelled</th></tr>
            </thead>
            <tbody>
              {days.map((d) => (
                <tr key={d.date} className={`admin-dashboard__table-row ${d.date === today ? "admin-dashboard__table-row--today" : ""}`}>
                  <td className="admin-dashboard__table-header-cell">{shortDate(d.date)}{d.date === today && " (today)"}</td>
                  <td>{d.booked}</td>
                  <td>{d.cancelled}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <>
          <div className="admin-dashboard__chart">
            {/* y-axis max label + recessive gridline */}
            <div className="admin-dashboard__chart-max-line" />
            <span className="admin-dashboard__chart-max-label">{max}</span>
            <div className="admin-dashboard__chart-bars" style={{ height: H }}>
              {days.map((d, i) => {
                const isToday = d.date === today;
                return (
                  <div
                    key={d.date}
                    className="admin-dashboard__chart-day"
                    onMouseEnter={() => setHover(i)}
                    onMouseLeave={() => setHover(null)}
                    onClick={() => setHover(i)}
                  >
                    {isToday && <div className="admin-dashboard__chart-crosshair" />}
                    {d.cancelled > 0 && (
                      <div
                        className="admin-dashboard__bar-cancelled"
                        style={{ height: (d.cancelled / max) * (H - 4), background: CANCELLED, opacity: hover === null || hover === i ? 1 : 0.5 }}
                      />
                    )}
                    {d.booked > 0 && (
                      <div
                        className={`${d.cancelled ? "" : "admin-dashboard__bar-booked--top"} admin-dashboard__bar-booked`}
                        style={{ height: (d.booked / max) * (H - 4), background: BOOKED, opacity: hover === null || hover === i ? 1 : 0.5 }}
                      />
                    )}
                    {hover === i && (
                      <div
                        className={`admin-dashboard__chart-tooltip ${
                          i < 4 ? "admin-dashboard__chart-tooltip--first" : i > days.length - 5 ? "admin-dashboard__chart-tooltip--last" : "admin-dashboard__chart-tooltip--middle"
                        }`}
                      >
                        <div className="admin-dashboard__table-row--today">{shortDate(d.date)}{isToday && " · today"}</div>
                        <div>{d.booked} booked · {d.cancelled} cancelled</div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
          <div className="admin-dashboard__chart-axis">
            <span>{shortDate(days[0].date)}</span>
            <span>Today</span>
            <span>{shortDate(days[days.length - 1].date)}</span>
          </div>
        </>
      )}
    </div>
  );
};

const AdminDashboard = ({ stats }) => {
  if (!stats) return <Loading label="Adding up the numbers…" />;
  const { totals, busiest, reviews } = stats;
  const active = totals.video + totals.in_person;
  const cancelRate = totals.total ? Math.round((totals.cancelled / totals.total) * 100) : 0;
  const topCount = Math.max(1, ...busiest.map((b) => b.count));

  return (
    <div className="admin-dashboard__dashboard">
      <div className="admin-dashboard__tiles">
        <Tile label="Upcoming" value={totals.upcoming} hint={`${totals.total} booking${totals.total === 1 ? "" : "s"} in total`} />
        <Tile label="Completed" value={totals.completed} hint={`${totals.no_show} missed`} />
        <Tile label="Cancelled" value={totals.cancelled} hint={`${cancelRate}% of all bookings`} />
        <Tile
          label="Average rating"
          value={reviews.average ?? "—"}
          hint={`${reviews.count} review${reviews.count === 1 ? "" : "s"} · ${stats.patients} patient${stats.patients === 1 ? "" : "s"} · ${stats.doctors} doctor${stats.doctors === 1 ? "" : "s"}`}
        />
      </div>

      {stats.money && (
        <div className="admin-dashboard__tiles-secondary">
          <Tile label="Revenue (after refunds)" value={`₹${((stats.money.collected - stats.money.refunded) / 100).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`} hint="Online plus marked paid at the clinic" />
          <Tile label="Collected" value={`₹${((stats.money.collected) / 100).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`} hint={`${`₹${((stats.money.online) / 100).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`} online · ${`₹${((stats.money.clinic) / 100).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`} at the clinic`} />
          <Tile label="Refunded" value={`₹${((stats.money.refunded) / 100).toLocaleString("en-IN", { maximumFractionDigits: 0 })}`} />
        </div>
      )}

      <DailyChart days={stats.days} today={stats.today} />

      <div className="admin-dashboard__breakdowns">
        <div className="card">
          <h3 className="admin-dashboard__breakdown-heading">Busiest doctors</h3>
          {busiest.length === 0 ? (
            <p className="small-muted">No bookings yet.</p>
          ) : (
            <ul className="admin-dashboard__doctor-list">
              {busiest.map((b) => (
                <li key={b.id}>
                  <div className="admin-dashboard__doctor-row">
                    <span className="admin-dashboard__doctor-name">
                      {b.name} <span className="text-muted">· {b.speciality}</span>
                    </span>
                    <span className="admin-dashboard__doctor-count">{b.count}</span>
                  </div>
                  <div className="admin-dashboard__doctor-bar-track">
                    <div className="admin-dashboard__doctor-bar" style={{ width: `${(b.count / topCount) * 100}%`, background: BOOKED }} />
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>

        <div className="card">
          <h3 className="admin-dashboard__breakdown-heading">Visit type</h3>
          {active === 0 ? (
            <p className="small-muted">No bookings yet.</p>
          ) : (
            <>
              <div className="admin-dashboard__visit-type-bar">
                {totals.in_person > 0 && <div style={{ flex: totals.in_person, background: BOOKED }} />}
                {totals.video > 0 && <div style={{ flex: totals.video, background: VIDEO }} />}
              </div>
              <div className="admin-dashboard__visit-type-legend">
                <span className="admin-dashboard__legend-item">
                  <span className="admin-dashboard__legend-swatch" style={{ background: BOOKED }} />
                  In person: {totals.in_person} ({Math.round((totals.in_person / active) * 100)}%)
                </span>
                <span className="admin-dashboard__legend-item">
                  <span className="admin-dashboard__legend-swatch" style={{ background: VIDEO }} />
                  Video: {totals.video} ({Math.round((totals.video / active) * 100)}%)
                </span>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default AdminDashboard;
