"use client"

import { useState } from "react"
import { Bar, BarChart, CartesianGrid, XAxis } from "recharts"
import { Button } from "../../flow-design/components/ui/button"
import { Input } from "../../flow-design/components/ui/input"
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger } from "../../flow-design/components/ui/dialog"
import { ChartContainer } from "../../flow-design/components/ui/chart"
import { PageHeader, PageHeaderTitle } from "../../flow-design/patterns/page-header"
import { SignInPage } from "../../flow-design/pages/authentication/sign-in"

export default function DemoClient({ records }: { records: { month: string; total: number }[] }) {
  const [clicks, setClicks] = useState(0)
  return <section>
    <PageHeader><PageHeaderTitle>Registry client components</PageHeaderTitle></PageHeader>
    <Button onClick={() => setClicks((value) => value + 1)}>Count {clicks}</Button>
    <label htmlFor="demo-input">Name</label><Input id="demo-input" />
    <Dialog><DialogTrigger>Open dialog</DialogTrigger><DialogContent><DialogHeader><DialogTitle>Dialog title</DialogTitle><DialogDescription>Dialog description</DialogDescription></DialogHeader></DialogContent></Dialog>
    <ChartContainer config={{ total: { label: "Total", color: "var(--chart-1)" } }} className="h-48 w-full" aria-label="Monthly totals"><BarChart data={records}><CartesianGrid vertical={false} /><XAxis dataKey="month" /><Bar dataKey="total" fill="var(--color-total)" /></BarChart></ChartContainer>
    <SignInPage logo={<span>Demo product</span>} onSignIn={async () => ({ status: "invalid-credentials" })} onVerifyMfa={async () => ({ status: "invalid-code", attemptsLeft: 1 })} onAuthenticated={() => {}} />
  </section>
}
