import { NavIcon } from './Sidebar'

type Props = {
  title: string // "Home settings"
  children: React.ReactNode
  // Controlled when given (the Uptime page opens it from its "hidden" chip);
  // otherwise it starts folded and the browser keeps track.
  open?: boolean
  onOpenChange?: (open: boolean) => void
}

// A page's own settings, folded up at the bottom of the page: the things that only
// matter there (Music Assistant's address, which monitors to hide...), so the
// Settings page keeps only what applies to the whole dashboard.
function PageSettings({ title, children, open, onOpenChange }: Props) {
  return (
    <details
      className="page-settings"
      open={open}
      onToggle={(event) => onOpenChange?.(event.currentTarget.open)}
    >
      <summary>
        <NavIcon page="settings" />
        {title}
      </summary>
      <div className="settings-grid page-settings-body">{children}</div>
    </details>
  )
}

export default PageSettings
