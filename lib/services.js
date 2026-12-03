// Services a company can offer, with the line drawing used on map pins.
// Icons are drawn on a 24x24 grid as stroke paths (no fills), white on the pin.
export const SERVICES = [
  { key: "window_cleaning", label: "Window cleaning",
    path: "M4 4h11v11H4zM9.5 4v11M4 9.5h11M19 14l.9 2.1L22 17l-2.1.9L19 20l-.9-2.1L16 17l2.1-.9z" },
  { key: "gutter_cleaning", label: "Gutter cleaning",
    path: "M3 11 12 4l9 7M3 12h18v2H3zM19 14v6M6 14v6h10v-6" },
  { key: "pressure_washing", label: "Pressure washing",
    path: "M2 13h8l2-3h3M10 13v5H7l-1-5M15 10l6-4M15 10h6M15 10l6 4M18 19a1.5 1.5 0 1 0 3 0c0-1-1.5-3-1.5-3s-1.5 2-1.5 3z" },
  { key: "irrigation", label: "Sprinklers & irrigation",
    path: "M12 21v-6M9 21h6M12 15a3 3 0 0 0 3-3H9a3 3 0 0 0 3 3zM12 9V7M7.5 10.5 6 9M16.5 10.5 18 9M5 6.5 3.5 5M19 6.5 20.5 5M12 4V3" },
  { key: "lawn_mowing", label: "Lawn mowing",
    path: "M15 3l-4 9M3 12h13v4H3zM4 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0M11 18a2 2 0 1 0 4 0a2 2 0 1 0-4 0M18 21l1-4 1 4M20.5 21l1-3 .5 3" },
  { key: "landscaping", label: "Landscaping",
    path: "M12 22v-5M6 17h12l-6-7zM8 11h8l-4-6z" },
  { key: "holiday_lighting", label: "Holiday lighting",
    path: "M2 5c5 4 15 4 20 0M7 7.5V9M12 8.5V10M17 7.5V9M7 9c-1.6 2-1.6 4.5 0 4.5S8.6 11 7 9zM12 10c-1.6 2-1.6 4.5 0 4.5s1.6-2.5 0-4.5zM17 9c-1.6 2-1.6 4.5 0 4.5S18.6 11 17 9z" },
  { key: "snow_removal", label: "Snow removal",
    path: "M9 3h6M12 3v9M6 12h12l-1.5 8h-9z" },
  { key: "other", label: "Other",
    path: "M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.4 2.4-2.4-.6-.6-2.4z" },
];

export const SERVICE_BY_KEY = Object.fromEntries(SERVICES.map((s) => [s.key, s]));

// Status symbols, same 24x24 stroke style.
export const STATUS_PATHS = {
  sold: "M12 2v20M17 5H9.5a3.5 3.5 0 0 0 0 7h5a3.5 3.5 0 0 1 0 7H6",
  not_interested: "M18 6 6 18M6 6l12 12",
  come_back: "M21 12a9 9 0 1 1-9-9c2.52 0 4.93 1 6.74 2.74L21 8M21 3v5h-5",
  not_home: "M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z",
  client: "M20 6 9 17l-5-5",
  dnk: "M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M5.6 5.6l12.8 12.8",
};
