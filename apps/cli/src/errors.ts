// Erro de uso ou de configuração (flag inválida, seleção desconhecida, id ocupado...): o CLI
// mostra a mensagem e sai com código 2, sem chamar provedor nem gravar nada.
export class UsageError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "UsageError";
  }
}
