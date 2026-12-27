/** Re-mounted on every change of screen, so each one fades in. */
export default function ScreenTransition({ children }: { children: React.ReactNode }) {
  return <div className="animate-fade space-y-4">{children}</div>;
}
