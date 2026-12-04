namespace Pulso192.Pipeline;

public interface IFonteDeOcorrencias
{
    Task<IReadOnlyList<RegistroBruto>> LerOcorrenciasAsync(CancellationToken cancellationToken);
}
