export default function ErrorMessage({ message, onDismiss }) {
  if (!message) return null;

  return (
    <div
      className="alert alert-danger d-flex align-items-center justify-content-between py-2 px-3 small mb-2"
      role="alert"
    >
      <span>{message}</span>
      {onDismiss && (
        <button
          type="button"
          className="btn-close btn-sm ms-2"
          aria-label="Close error message"
          onClick={onDismiss}
        />
      )}
    </div>
  );
}
