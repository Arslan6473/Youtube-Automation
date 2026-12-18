"use client";
import { Button, Empty } from "@/components/ui";
export default function ErrorPage({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) { return <Empty title="This page could not load" action={<Button onClick={reset}>Try again</Button>}>The database may be paused or unreachable. Free Supabase projects pause after a week without use and can be resumed from the Supabase dashboard.{error.digest && ` Log reference ${error.digest}.`}</Empty>; }
