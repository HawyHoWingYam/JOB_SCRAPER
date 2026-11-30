import React, { useLayoutEffect, useRef } from "react";
import {
  LayoutDashboard,
  Briefcase,
  PlusCircle,
  CalendarClock,
  Settings,
  DatabaseZap,
  BrainCircuit,
  Building2,
  ListTree,
} from "lucide-react";
import "./Sidebar.css";

const Sidebar = ({ activeView, setActiveView }) => {
  const navigationRef = useRef(null);
  const currentPageRef = useRef(null);
  const navItems = [
    { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
    { group: "Data", id: "jobs", label: "Job Browser", icon: Briefcase },
    { id: "add-job", label: "Add Job", icon: PlusCircle },
    { id: "companies", label: "Companies", icon: Building2 },
    {
      group: "Collection",
      id: "scheduler",
      label: "Scheduler",
      icon: CalendarClock,
    },
    { id: "crawl-tasks", label: "Crawl Tasks", icon: ListTree },
    { id: "offertoday-keywords", label: "OfferToday Keywords", icon: ListTree },
    {
      group: "Processing",
      id: "ai",
      label: "AI Enrichment",
      icon: BrainCircuit,
    },
    { id: "settings", label: "Settings", icon: Settings },
  ];

  useLayoutEffect(() => {
    const target = currentPageRef.current;
    const navigation = navigationRef.current;
    let live = true;
    const reveal = () => {
      if (!live || currentPageRef.current !== target || !target?.isConnected)
        return;
      // Scroll only the rail. scrollIntoView also changes Chromium's next Tab
      // starting point, which would bypass the shell's first skip link.
      const bounds = navigation.getBoundingClientRect();
      const item = target.getBoundingClientRect();
      const padding = getComputedStyle(navigation);
      const left = bounds.left + parseFloat(padding.paddingLeft || 0);
      const right = bounds.right - parseFloat(padding.paddingRight || 0);
      const top = bounds.top + parseFloat(padding.paddingTop || 0);
      const bottom = bounds.bottom - parseFloat(padding.paddingBottom || 0);
      if (item.left < left) navigation.scrollLeft += item.left - left;
      else if (item.right > right) navigation.scrollLeft += item.right - right;
      if (item.top < top) navigation.scrollTop += item.top - top;
      else if (item.bottom > bottom)
        navigation.scrollTop += item.bottom - bottom;
    };
    reveal();
    if (!target || typeof ResizeObserver === "undefined")
      return () => {
        live = false;
      };
    const observer = new ResizeObserver(reveal);
    observer.observe(navigation);
    observer.observe(target);
    return () => {
      live = false;
      observer.disconnect();
    };
  }, [activeView]);

  return (
    <aside className="sidebar glass-panel">
      <div className="sidebar-header">
        <div className="logo-container">
          <DatabaseZap className="logo-icon" size={26} />
          <h1 className="logo-text">JobsDB Ops</h1>
        </div>
        <div className="logo-subtitle">Crawler operations console</div>
      </div>

      <p id="navigation-scroll-help" className="navigation-scroll-help">
        Scroll to more pages
      </p>

      <nav
        ref={navigationRef}
        className="sidebar-nav"
        aria-label="Main navigation"
        aria-describedby="navigation-scroll-help"
      >
        {navItems.map((item) => {
          const Icon = item.icon;
          const isActive = activeView === item.id;
          return (
            <React.Fragment key={item.id}>
              {item.group && (
                <h2 className="nav-group-heading">{item.group}</h2>
              )}
              <button
                type="button"
                ref={isActive ? currentPageRef : undefined}
                aria-current={isActive ? "page" : undefined}
                className={`nav-item ${item.id === "settings" ? "nav-settings" : ""} ${isActive ? "active" : ""}`}
                onClick={() => setActiveView(item.id)}
                aria-label={item.label}
              >
                <Icon size={20} className="nav-icon" aria-hidden="true" />
                <span>{item.label}</span>
                {isActive && <div className="active-indicator" />}
              </button>
            </React.Fragment>
          );
        })}
      </nav>

      <div className="sidebar-footer">
        <div className="system-status">
          <div className="status-dot" aria-hidden="true"></div>
          <span>Console Ready</span>
        </div>
      </div>
    </aside>
  );
};

export default Sidebar;
