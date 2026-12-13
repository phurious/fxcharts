class PineError(Exception):
    """Base for all Pine front-end errors; carries a 1-based position."""

    def __init__(self, message, line, col):
        super().__init__(f"{line}:{col}: {message}")
        self.message = message
        self.line = line
        self.col = col


class PineSyntaxError(PineError):
    pass


class PineUnsupportedError(PineError):
    pass
