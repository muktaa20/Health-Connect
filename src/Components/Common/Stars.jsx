import React, { useState } from "react";
import { Star } from "lucide-react";
import "./Stars.css";

// Shows `value` stars out of 5. With onChange it becomes a picker (tap or click a star).
const Stars = ({ value = 0, onChange, size = 18 }) => {
  const [hover, setHover] = useState(0);
  const shown = hover || value;
  const labels = ["Poor", "Fair", "Good", "Very good", "Excellent"];

  if (!onChange) {
    return (
      <span className="stars__rating" aria-label={`${value} out of 5 stars`}>
        {[1, 2, 3, 4, 5].map((n) => (
          <Star
            key={n}
            size={size}
            className={n <= Math.round(value) ? "stars__star--filled" : "stars__star--empty"}
          />
        ))}
      </span>
    );
  }

  return (
    <div className="stars__input-row">
      <div className="stars__rating" role="radiogroup" aria-label="Rating" onMouseLeave={() => setHover(0)}>
        {[1, 2, 3, 4, 5].map((n) => (
          <button
            key={n}
            type="button"
            role="radio"
            aria-checked={value === n}
            aria-label={`${n} star${n > 1 ? "s" : ""}`}
            onClick={() => onChange(n)}
            onMouseEnter={() => setHover(n)}
            className="stars__star-button"
          >
            <Star size={size} className={n <= shown ? "stars__star--filled" : "stars__star--empty"} />
          </button>
        ))}
      </div>
      {shown > 0 && <span className="small-soft">{labels[shown - 1]}</span>}
    </div>
  );
};

export default Stars;
