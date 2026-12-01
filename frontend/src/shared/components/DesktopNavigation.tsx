import { NavLink } from "react-router-dom"
import { useTranslation } from "react-i18next"
import { cn } from "@/lib/utils"
import { getEnabledNavItems } from "@/shared/config/navigation"
import { prefetchRoute } from "@/shared/config/routeLoaders"

const items = [
  ...getEnabledNavItems("main"),
  ...getEnabledNavItems("bottom"),
]

export function DesktopNavigation() {
  const { t } = useTranslation("nav")

  return (
    <nav
      aria-label={t("mainNav")}
      className="absolute inset-x-0 top-full hidden h-12 overflow-x-auto border-b border-border/60 bg-background no-scrollbar md:block"
    >
      <ul className="flex h-full w-max min-w-full items-center justify-center gap-2 px-4 lg:gap-4 lg:px-6">
        {items.map(({ id, path, icon: Icon, labelKey }) => (
          <li key={id} className="shrink-0">
            <NavLink
              to={path}
              end={id === "dashboard"}
              onMouseEnter={() => prefetchRoute(path)}
              onFocus={() => prefetchRoute(path)}
              className={({ isActive }) =>
                cn(
                  "flex h-10 items-center gap-2 whitespace-nowrap rounded-md px-2 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring lg:px-3",
                  isActive
                    ? "bg-accent/50 text-primary"
                    : "text-muted-foreground hover:bg-accent/30 hover:text-foreground",
                )
              }
            >
              <Icon className="size-4 shrink-0" aria-hidden="true" />
              <span>{t(labelKey)}</span>
            </NavLink>
          </li>
        ))}
      </ul>
    </nav>
  )
}
