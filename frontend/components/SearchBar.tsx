"use client";

import { forwardRef } from "react";
import Icon from "./Icon";

type SearchBarProps = {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  label?: string;
  className?: string;
  shortcut?: string;
};

const SearchBar = forwardRef<HTMLInputElement, SearchBarProps>(function SearchBar(
  { value, onChange, placeholder, label, className = "", shortcut },
  ref,
) {
  return (
    <label
      className={`search-bar${value ? " has-value" : ""}${shortcut ? " has-shortcut" : ""}${className ? ` ${className}` : ""}`}
    >
      <span className="search-bar-icon" aria-hidden="true">
        <Icon name="search" size={18} />
      </span>
      <input
        ref={ref}
        type="search"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        aria-label={label ?? placeholder}
      />
      {value ? (
        <button
          type="button"
          className="search-bar-clear"
          aria-label="Hapus pencarian"
          onClick={() => onChange("")}
        >
          <Icon name="x" size={15} />
        </button>
      ) : null}
      {shortcut ? <kbd className="search-bar-shortcut">{shortcut}</kbd> : null}
    </label>
  );
});

export default SearchBar;
