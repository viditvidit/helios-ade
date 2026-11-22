import { ArrowRight01Icon } from "@hugeicons/core-free-icons"
import { Badge } from "@/components/ui/badge"
import { Icon } from "@/components/ui/icon"
import { useLayoutEffect, useRef, useState, type ReactNode } from "react"
import { open } from "@tauri-apps/plugin-dialog"
import { Button } from "@/components/ui/button"
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog"
import { projectVisible, type ProjectPreferences } from "@/shared/hub"
import { projectName, type Project } from "../Sessions/workspaceState"
import { ProjectRenameDialog } from "./ProjectRenameDialog"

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
  const [rename, setRename] = useState<{ project: Project; trigger: HTMLElement }>()
  const [removing, setRemoving] = useState<Project>()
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
    if (!removing) return
    setBusy(true); setError("")
    try {
      await update(removing.directory, { registration: "removed" })
      setRemoving(undefined)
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
        <Button variant="outline" size="sm" onClick={event => {
          setError(""); setRename({ project, trigger: event.currentTarget })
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
                setError(""); setRemoving(item)
              }}>Remove</Button>
            </div>
          </div>
        })}
      </section>
    </>}
    {rename && <ProjectRenameDialog project={rename.project} returnFocus={rename.trigger} close={() => setRename(undefined)}
      update={name => update(rename.project.directory, { name })} />}
    {error && !removing && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <Dialog open={Boolean(removing)} onOpenChange={open => { if (!open && !busy) setRemoving(undefined) }}>
      <DialogContent>
        <form className="space-y-4" onSubmit={event => { event.preventDefault(); void submit() }}>
          <DialogHeader>
            <DialogTitle>{removing ? `Remove ${projectName(removing)}?` : "Remove project?"}</DialogTitle>
            <DialogDescription>This removes the project from your list. Its folders and saved chats are kept.</DialogDescription>
          </DialogHeader>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <DialogFooter>
            <Button type="button" variant="ghost" disabled={busy} onClick={() => setRemoving(undefined)}>Cancel</Button>
            <Button type="submit" disabled={busy} variant="destructive">Remove project</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  </>
}
