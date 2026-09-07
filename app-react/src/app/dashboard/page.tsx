export default function DashboardPage() {
  return (
    <div className="p-8">
      <h1 className="text-3xl font-heading font-bold mb-6">Dashboard</h1>
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-6">
        <div className="p-6 bg-card rounded-2xl border shadow-sm">
          <p className="text-muted-foreground text-sm">Total de Itens</p>
          <p className="text-2xl font-bold">0</p>
        </div>
        <div className="p-6 bg-card rounded-2xl border shadow-sm">
          <p className="text-muted-foreground text-sm">Alertas de Estoque</p>
          <p className="text-2xl font-bold text-destructive">0</p>
        </div>
        <div className="p-6 bg-card rounded-2xl border shadow-sm">
          <p className="text-muted-foreground text-sm">Valor Total</p>
          <p className="text-2xl font-bold">R$ 0,00</p>
        </div>
        <div className="p-6 bg-card rounded-2xl border shadow-sm">
          <p className="text-muted-foreground text-sm">Eventos do Mês</p>
          <p className="text-2xl font-bold">0</p>
        </div>
      </div>
    </div>
  );
}
