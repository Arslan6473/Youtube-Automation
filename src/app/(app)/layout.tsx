import { RenderProvider } from "@/components/render-provider";
import { Sidebar } from "@/components/sidebar";
import { requirePage } from "@/server/page";
// Never prerender: a build without environment variables would bake the setup redirect into every page.
export const dynamic = "force-dynamic";
export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const { user } = await requirePage();
  return <RenderProvider><div className="lg:grid lg:grid-cols-[236px_1fr]"><Sidebar email={user.email} /><main className="min-w-0 px-4 pb-36 pt-6 sm:px-8 lg:pt-9"><div className="mx-auto max-w-6xl">{children}</div></main></div></RenderProvider>;
}
