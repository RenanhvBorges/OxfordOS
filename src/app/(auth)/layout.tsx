export default function AuthLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-gradient-to-br from-brand-50 to-slate-100 p-4">
      <div className="w-full max-w-sm">
        <div className="mb-8 text-center">
          <div className="mb-2 inline-flex h-12 w-12 items-center justify-center rounded-xl bg-brand-600 text-lg font-bold text-white">
            O
          </div>
          <h1 className="text-xl font-semibold text-slate-900">OxfordOS</h1>
          <p className="text-sm text-slate-500">Oxford Soluções Digitais</p>
        </div>
        {children}
      </div>
    </main>
  );
}
