"""Exception hierarchy for MCP financial data sources."""


class DataSourceError(Exception):
    """Base exception for data source errors."""


class LoginError(DataSourceError):
    """Exception raised for login failures to the data source."""


class NoDataFoundError(DataSourceError):
    """Exception raised when no data is found for the given query."""
