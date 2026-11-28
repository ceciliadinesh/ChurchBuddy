
import React, { useState } from "react";

const API_URL = "http://localhost:3002";

export default function AIChat() {
  const [messages, setMessages] = useState([]);
  const [question, setQuestion] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");

  async function sendMessage(e) {
    e.preventDefault();

    const message = question.trim();
    if (!message || loading) return;

    const token = sessionStorage.getItem("admin_token");

    if (!token) {
      setError("Please log in to ChurchBuddy Admin first.");
      return;
    }

    setError("");
    setQuestion("");

    const previousHistory = messages.map(item => ({
      role: item.role,
      content: item.content
    }));

    setMessages(prev => [
      ...prev,
      { role: "user", content: message }
    ]);

    setLoading(true);

    try {
      const response = await fetch(`${API_URL}/api/chat`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          message,
          history: previousHistory
        })
      });

      const data = await response.json();

      if (!response.ok) {
        throw new Error(data.error || "Something went wrong.");
      }

      setMessages(prev => [
        ...prev,
        {
          role: "assistant",
          content: data.reply || "No reply received."
        }
      ]);
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div style={styles.page}>
      <div style={styles.header}>
        <h2>ChurchBuddy AI</h2>
        <p>Ask questions about lectors, availability and assignments.</p>
      </div>

      <div style={styles.chat}>
        {messages.length === 0 && (
          <div style={styles.welcome}>
            <h3>How can I help?</h3>
            <p>Ask me about your ChurchBuddy lector records.</p>
          </div>
        )}

        {messages.map((item, index) => (
          <div
            key={index}
            style={{
              ...styles.message,
              ...(item.role === "user"
                ? styles.userMessage
                : styles.aiMessage)
            }}
          >
            <strong>
              {item.role === "user" ? "You" : "ChurchBuddy AI"}
            </strong>
            <p style={styles.messageText}>{item.content}</p>
          </div>
        ))}

        {loading && (
          <div style={styles.aiMessage}>
            ChurchBuddy AI is thinking...
          </div>
        )}
      </div>

      {error && <div style={styles.error}>{error}</div>}

      <form onSubmit={sendMessage} style={styles.form}>
        <input
          value={question}
          onChange={e => setQuestion(e.target.value)}
          placeholder="Ask ChurchBuddy AI something..."
          style={styles.input}
          disabled={loading}
        />
        <button type="submit" disabled={loading || !question.trim()} style={styles.button}>
          {loading ? "Sending..." : "Send"}
        </button>
      </form>
    </div>
  );
}

const styles = {
  page: {
    maxWidth: "850px",
    margin: "30px auto",
    padding: "20px",
    fontFamily: "Arial, sans-serif",
    color: "#222"
  },
  header: {
    marginBottom: "20px"
  },
  chat: {
    minHeight: "400px",
    maxHeight: "550px",
    overflowY: "auto",
    padding: "20px",
    background: "#f5f6f8",
    borderRadius: "12px",
    display: "flex",
    flexDirection: "column",
    gap: "14px"
  },
  welcome: {
    textAlign: "center",
    margin: "auto",
    color: "#666"
  },
  message: {
    padding: "14px 16px",
    borderRadius: "12px",
    maxWidth: "85%",
    whiteSpace: "pre-wrap",
    overflowWrap: "anywhere"
  },
  userMessage: {
    alignSelf: "flex-end",
    background: "#dcecff"
  },
  aiMessage: {
    alignSelf: "flex-start",
    background: "#ffffff",
    border: "1px solid #e2e2e2"
  },
  messageText: {
    marginBottom: 0,
    lineHeight: 1.5
  },
  error: {
    marginTop: "12px",
    padding: "12px",
    background: "#ffe8e8",
    color: "#a00000",
    borderRadius: "8px"
  },
  form: {
    display: "flex",
    gap: "10px",
    marginTop: "15px"
  },
  input: {
    flex: 1,
    padding: "14px",
    border: "1px solid #ccc",
    borderRadius: "8px",
    fontSize: "15px"
  },
  button: {
    padding: "12px 22px",
    border: "none",
    borderRadius: "8px",
    background: "#173e67",
    color: "white",
    cursor: "pointer"
  }
};
