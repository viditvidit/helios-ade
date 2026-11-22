import { ArrowRight01Icon } from "@hugeicons/core-free-icons"
import { Badge } from "@/components/ui/badge"
import { Icon } from "@/components/ui/icon"
import { useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { open } from "@tauri-apps/plugin-dialog"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { Input } from "@/components/ui/input"
import { Label } from "@/components/ui/label"
import { projectVisible, type ProjectPreferences } from "@/shared/hub"
import { projectName, type Project } from "../Sessions/workspaceState"

export function ProjectsSettings({ projects, add, update, computerNames, renderProject }: {
  projects: Project[]
  add: (directories: string[]) => Promise<string>
  update: (directory: string, changes: Partial<ProjectPreferences>) => void | Promise<void>
  computerNames: (project: Project) => string[]
  renderProject: (project: Project) => ReactNode
}) {
  const [directory, setDirectory] = useState<string>()
  const heading = useRef<HTMLHeadingElement>(null)
  const lastProject = useRef<string>(undefined)
  const [action, setAction] = useState<{ kind: "rename" | "remove"; project: Project }>()
  const [name, setName] = useState("")
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState("")
  const visible = projects.filter(projectVisible)
  const project = visible.find(item => item.directory === directory)

  useLayoutEffect(() => {
    if (directory) {
      heading.current?.closest(".settings-page")?.scrollTo(0, 0)
      heading.current?.focus({ preventScroll: true })
      lastProject.current = directory
    } else if (lastProject.current) {
      const buttons = heading.current?.closest(".settings-section")?.querySelectorAll<HTMLButtonElement>("[data-project-edit]")
      const button = Array.from(buttons ?? []).find(button => button.dataset.projectEdit === lastProject.current)
      const returnTo = button ?? heading.current
      returnTo?.focus()
      lastProject.current = undefined
    }
  }, [directory])

  async function addProject() {
    setBusy(true); setError("")
    try {
      const directories = await open({ directory: true, multiple: true, title: "Choose project folders" })
      if (!directories?.length) return
      setDirectory(await add(directories))
    } catch (error) { setError(String(error)) }
    finally { setBusy(false) }
  }

  async function submit() {
    if (!action) return
    setBusy(true); setError("")
    try {
      await update(action.project.directory, action.kind === "rename" ? { name: name.trim() } : { registration: "removed" })
      setAction(undefined)
    } catch (error) { setError(String(error)) }
    finally { setBusy(false) }
  }

  return <>
    {project ? <>
      <nav aria-label="Breadcrumb" className="flex min-w-0 items-center gap-1.5 text-sm text-muted-foreground">
        <Button size="sm" variant="ghost" onClick={() => setDirectory(undefined)}>Projects</Button>
        <Icon icon={ArrowRight01Icon} size={14} aria-hidden="true" />
        <span className="truncate" aria-current="page">{projectName(project)}</span>
      </nav>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="settings-project" ref={heading} tabIndex={-1}>{projectName(project)}</h2>
        <Button variant="outline" size="sm" onClick={() => {
          setError(""); setName(projectName(project)); setAction({ kind: "rename", project })
        }}>Edit project name</Button>
      </div>
      {renderProject(project)}
    </> : <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id="settings-project" ref={heading} tabIndex={-1}>Projects</h2>
        <Button onClick={() => void addProject()} disabled={busy}>Add project</Button>
      </div>
      <section className="settings-card divide-y divide-border" aria-label="Projects">
        {!visible.length && <p className="p-4 text-muted-foreground">Choose one or more folders to add a project.</p>}
        {visible.map(item => {
          const name = projectName(item)
          const computers = computerNames(item)
          return <div key={item.directory} className="flex flex-wrap items-center justify-between gap-3 p-4">
            <div className="min-w-0">
              <p className="font-medium">{name}</p>
              <p className="break-all text-xs text-muted-foreground">{item.directory}</p>
              {computers.length > 0 && <div className="mt-2 flex flex-wrap gap-1.5" aria-label="Project computers">
                {computers.map(computer => <Badge key={computer}>{computer}</Badge>)}
              </div>}
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" aria-label={`Edit ${name}`} onClick={() => {
                setError(""); setDirectory(item.directory)
              }} data-project-edit={item.directory}>Edit</Button>
              <Button variant="ghost" size="sm" aria-label={`Remove ${name}`} onClick={() => {
                setError(""); setAction({ kind: "remove", project: item })
              }}>Remove</Button>
            </div>
          </div>
        })}
      </section>
    </>}
    {error && !action && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <Dialog open={Boolean(action)} onOpenChange={open => { if (!open && !busy) setAction(undefined) }}>
      <DialogContent>
        <form className="space-y-4" onSubmit={event => { event.preventDefault(); void submit() }}>
          <DialogHeader>
            <DialogTitle>{action?.kind === "remove" ? `Remove ${projectName(action.project)}?` : "Edit project name"}</DialogTitle>
            <DialogDescription>{action?.kind === "remove"
              ? "This removes the project from your list. Its folders and saved chats are kept."
              : "The project name appears in Settings and the workspace."}</DialogDescription>
          </DialogHeader>
          {action?.kind === "rename" && <div className="space-y-2">
            <Label htmlFor="project-name">Project name</Label>
            <Input id="project-name" value={name} required maxLength={120} onChange={event => setName(event.target.value)} />
          </div>}
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setAction(undefined)}>Cancel</Button>
            <Button type="submit" disabled={busy || (action?.kind === "rename" && !name.trim())}
              variant={action?.kind === "remove" ? "destructive" : "default"}>{action?.kind === "remove" ? "Remove project" : "Save name"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </>
}
