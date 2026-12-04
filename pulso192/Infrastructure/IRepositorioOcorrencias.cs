using Pulso192.Domain;

namespace Pulso192.Infrastructure;

public interface IRepositorioOcorrencias
{
    Task<LotePersistenciaResultado> SalvarLoteAsync(
        IReadOnlyList<Ocorrencia> ocorrencias,
        CancellationToken cancellationToken);

    Task<(IReadOnlyList<Ocorrencia> Itens, int Total)> ListarAsync(
        int pagina,
        int tamanhoPagina,
        string? municipio,
        string? bairro,
        DateTime? inicioUtc,
        DateTime? fimExclusivoUtc,
        CancellationToken cancellationToken);
}
