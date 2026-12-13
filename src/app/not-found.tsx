import Link from "next/link";
import { EmptyState } from "@/components/brand/empty-state";

export default function NotFound() {
  return <main className="state-page"><EmptyState illustration="rest" heading="h1" title="This page isn’t here" description="The link may be old or mistyped. Your workspaces are a click away."
    action={<Link className="text-link" href="/workspaces">Go to your workspaces</Link>} /></main>;
}
