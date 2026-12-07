export class MatchValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MatchValidationError";
  }
}

export class DrawError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "DrawError";
  }
}

export class ViewError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ViewError";
  }
}

export class MachineStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MachineStateError";
  }
}

export class PlayerContractError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlayerContractError";
  }
}

export class PlayerSetupError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PlayerSetupError";
  }
}
