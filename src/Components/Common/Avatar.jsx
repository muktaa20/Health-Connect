import React from "react";
import "./Avatar.css";

// A person's profile photo, or their initial when they haven't added one.
const SIZES = { sm: "avatar__small", md: "avatar__medium", lg: "avatar__large" };

const Avatar = ({ name = "", photo = "", size = "md", className = "" }) =>
  photo ? (
    <img src={photo} alt="" className={`${SIZES[size]} avatar__image ${className}`} />
  ) : (
    <span
      aria-hidden="true"
      className={`${SIZES[size]} avatar__initial ${className}`}
    >
      {(name || "?").trim().charAt(0)}
    </span>
  );

export default Avatar;
