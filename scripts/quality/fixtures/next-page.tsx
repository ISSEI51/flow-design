import DemoClient from "./demo-client"

export default async function RegistryDemo() {
  const records = await Promise.resolve([{ month: "Jan", total: 12 }, { month: "Feb", total: 18 }])
  return <main><h1>Registry server page</h1><DemoClient records={records} /></main>
}
