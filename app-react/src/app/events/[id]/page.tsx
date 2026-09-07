export default function PublicEventPage({ params }: { params: { id: string } }) {
  return (
    <div className="p-8">
      <h1 className="text-3xl font-heading font-bold mb-6">Retorno de Evento</h1>
      <p className="text-muted-foreground">Evento ID: {params.id}</p>
      <div className="mt-8 p-6 bg-card rounded-2xl border shadow-sm">
        <p>Área de conferência de materiais para colaboradores.</p>
      </div>
    </div>
  );
}
