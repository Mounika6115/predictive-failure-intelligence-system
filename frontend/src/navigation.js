export const NAV_GROUPS = [
  {
    label: "Overview",
    items: [
      { to: "/", label: "Executive Dashboard", icon: "dashboard", end: true },
      { to: "/monitoring", label: "Live Monitoring", icon: "activity" },
    ],
  },
  {
    label: "Intelligence",
    items: [
      { to: "/prediction", label: "Failure Prediction", icon: "brain" },
      { to: "/incidents", label: "Incident Intelligence", icon: "search" },
      { to: "/recommendations", label: "AI Recommendations", icon: "sparkles" },
    ],
  },
  {
    label: "Operations",
    items: [
      { to: "/simulation", label: "Simulation Lab", icon: "flask" },
      { to: "/alerts", label: "Alert Center", icon: "bell" },
      { to: "/settings", label: "System Settings", icon: "settings" },
    ],
  },
];

export const NAV_ITEMS = NAV_GROUPS.flatMap((group) => group.items);

export const PAGE_META = {
  "/": { title: "Executive Dashboard", section: "Overview" },
  "/monitoring": { title: "Live Monitoring", section: "Overview" },
  "/prediction": { title: "Failure Prediction", section: "Intelligence" },
  "/incidents": { title: "Incident Intelligence", section: "Intelligence" },
  "/recommendations": { title: "AI Recommendations", section: "Intelligence" },
  "/simulation": { title: "Simulation Lab", section: "Operations" },
  "/alerts": { title: "Alert Center", section: "Operations" },
  "/settings": { title: "System Settings", section: "Operations" },
};

export function pageMeta(pathname) {
  return PAGE_META[pathname] || { title: "Page not found", section: "PFIS" };
}
