import { useId } from 'react'

// One setting: title and description on the left, the control on the right.
// The title's id labels the control, so screen readers announce "Layout, radio group".
export default function Row({
  title,
  description,
  control,
  children,
}: {
  title: string
  description: React.ReactNode
  control: (labelId: string) => React.ReactNode
  children?: React.ReactNode
}) {
  const labelId = useId()
  return (
    <div className="setting">
      <div className="setting-text">
        <div id={labelId} className="setting-title">
          {title}
        </div>
        <p className="setting-description">{description}</p>
        {children}
      </div>
      <div className="setting-control">{control(labelId)}</div>
    </div>
  )
}
