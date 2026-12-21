import React, { useEffect, useRef, useState } from "react";
import { Stethoscope, Menu, X, ChevronDown, User, Calendar, LogOut, ShieldCheck, FileText, UserPlus } from "lucide-react";
import { NavLink, Link, useLocation } from "react-router-dom";
import { API_URL } from "../../config";
import NotificationBell from "./NotificationBell";
import "./Navbar.css";

const LINKS = [
  ["/", "Home"],
  ["/doctors", "Doctors"],
  ["/department", "Departments"],
  ["/about", "About"],
  ["/news", "News"],
  ["/contact", "Contact"],
];

const Navbar = () => {
  const [open, setOpen] = useState(false);
  const [userMenuOpen, setUserMenuOpen] = useState(false);
  const [isAdmin, setIsAdmin] = useState(false);
  const [isDoctor, setIsDoctor] = useState(false);
  const userName = localStorage.getItem("username") || "";
  const [photo, setPhoto] = useState(() => localStorage.getItem("photo") || "");

  useEffect(() => {
    const sync = () => setPhoto(localStorage.getItem("photo") || "");
    window.addEventListener("profile-photo", sync);
    window.addEventListener("storage", sync);
    return () => {
      window.removeEventListener("profile-photo", sync);
      window.removeEventListener("storage", sync);
    };
  }, []);
  const menuRef = useRef(null);
  const { pathname } = useLocation();

  useEffect(() => {
    const token = localStorage.getItem("token");
    if (!token) return;
    fetch(`${API_URL}/auth/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then((res) => (res.ok ? res.json() : null))
      .then((me) => {
        setIsAdmin(Boolean(me?.is_admin));
        setIsDoctor(Boolean(me?.doctor_id));
        if (me) {
          if (me.photo) localStorage.setItem("photo", me.photo);
          else localStorage.removeItem("photo");
          setPhoto(me.photo || "");
        }
      })
      .catch(() => {});
  }, []);

  // Close menus on navigation, outside click and Escape.
  useEffect(() => {
    setOpen(false);
    setUserMenuOpen(false);
  }, [pathname]);
  useEffect(() => {
    const onDown = (e) => menuRef.current && !menuRef.current.contains(e.target) && setUserMenuOpen(false);
    const onKey = (e) => e.key === "Escape" && (setUserMenuOpen(false), setOpen(false));
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);

  const handleLogout = () => {
    localStorage.removeItem("token");
    localStorage.removeItem("username");
    localStorage.removeItem("photo");
    window.location.href = "/signin";
  };

  const linkCls = ({ isActive }) =>
    `navbar__link ${isActive ? "navbar__link--active" : "navbar__link--inactive"}`;
  const itemCls = "navbar__menu-item";

  const accountLinks = [
    ["/profile", "My profile", User, true],
    ["/appointments", "My appointments", Calendar, true],
    ["/records", "My records", FileText, true],
    ["/doctor-portal", "Doctor portal", Stethoscope, isDoctor],
    ["/admin", "Admin", ShieldCheck, isAdmin],
    ["/join-as-doctor", "Join as a doctor", UserPlus, !isDoctor],
  ].filter((l) => l[3]);

  return (
    <nav className="navbar__nav" aria-label="Main">
      <div className="navbar__bar">
        <Link to="/" className="navbar__logo">
          <Stethoscope size={20} className="text-brand" /> Health Connect
        </Link>

        <div className="navbar__desktop-links">
          {LINKS.map(([to, label]) => (
            <NavLink key={to} to={to} end={to === "/"} className={linkCls}>
              {label}
            </NavLink>
          ))}
        </div>

        <div className="navbar__actions">
          <Link
            to="/find-doctor"
            className="navbar__help-link"
          >
            Help me choose
          </Link>
          {userName ? (
            <>
              <NotificationBell />
              <div className="navbar__user-menu" ref={menuRef}>
                <button
                  className="navbar__user-menu-button"
                  aria-label="Account menu"
                  aria-haspopup="menu"
                  aria-expanded={userMenuOpen}
                  onClick={() => setUserMenuOpen((v) => !v)}
                >
                  {photo ? (
                    <img src={photo} alt="" className="navbar__user-photo" />
                  ) : (
                    <span className="navbar__user-initial">
                      {userName[0]}
                    </span>
                  )}
                  <span className="navbar__user-name">{userName}</span>
                  <ChevronDown size={16} className={`navbar__chevron ${userMenuOpen ? "navbar__chevron--open" : ""}`} />
                </button>
                {userMenuOpen && (
                  <div role="menu" className="navbar__user-menu-panel">
                    {accountLinks.map(([to, label, icon]) => { const Icon = icon; return (
                      <Link key={to} to={to} role="menuitem" className={itemCls}>
                        <Icon size={16} className="text-faint" /> {label}
                      </Link>
                    ); })}
                    <div className="navbar__menu-divider" />
                    <button role="menuitem" onClick={handleLogout} className={`${itemCls} navbar__menu-item--logout`}>
                      <LogOut size={16} /> Log out
                    </button>
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="navbar__guest-links">
              <Link to="/signin" className="navbar__log-in-link">
                Log in
              </Link>
              <Link to="/signup" className="navbar__sign-up-link">
                Sign up
              </Link>
            </div>
          )}
          <button
            type="button"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            className="navbar__mobile-menu-button"
            onClick={() => setOpen((v) => !v)}
          >
            {open ? <X /> : <Menu />}
          </button>
        </div>
      </div>

      {open && (
        <div className="navbar__mobile-menu">
          <div className="navbar__mobile-links">
            {LINKS.map(([to, label]) => (
              <NavLink key={to} to={to} end={to === "/"} className={linkCls}>
                {label}
              </NavLink>
            ))}
            <NavLink to="/find-doctor" className={linkCls}>
              Help me choose a doctor
            </NavLink>
          </div>
          {!userName && (
            <div className="navbar__mobile-guest-links">
              <Link to="/signin" className="navbar__mobile-log-in-link">
                Log in
              </Link>
              <Link to="/signup" className="navbar__mobile-sign-up-link">
                Sign up
              </Link>
            </div>
          )}
        </div>
      )}
    </nav>
  );
};

export default Navbar;
