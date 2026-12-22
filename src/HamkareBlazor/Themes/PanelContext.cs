namespace HamkareBlazor;

public class PanelContext
{
    public bool IsDarkMode { get; set; }

    public string? BasePath { get; set; }

    public string? ReturnUrl { get; set; }

    public event Action? OnChange;

    public string Url(string relative)
    {
        if (!string.IsNullOrWhiteSpace(ReturnUrl))
            return string.IsNullOrWhiteSpace(BasePath)
                ? ReturnUrl
                : $"/{BasePath.Trim('/')}/{ReturnUrl.TrimStart('/')}";

        return string.IsNullOrWhiteSpace(BasePath)
            ? relative
            : $"/{BasePath.Trim('/')}/{relative.TrimStart('/')}";
    }

    public void SetDarkMode(bool value)
    {
        if (IsDarkMode != value)
        {
            IsDarkMode = value;
            NotifyStateChanged();
        }
    }

    private void NotifyStateChanged() => OnChange?.Invoke();
}
