package com.somilmanke.offerlane

// The Android half of the shell (v4 P4.6), called only from src-tauri/src/android.rs (the page has no permission for it).
// Secrets: AES-256-GCM under a key generated inside AndroidKeyStore (it never leaves it); only the IV and ciphertext are
// stored, in this app's private prefs, with the name as associated data so a value can't be moved to another name.
// Nothing here logs a value.
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.net.Uri
import android.security.keystore.KeyGenParameterSpec
import android.security.keystore.KeyProperties
import android.util.Base64
import app.tauri.annotation.Command
import app.tauri.annotation.InvokeArg
import app.tauri.annotation.TauriPlugin
import app.tauri.plugin.Invoke
import app.tauri.plugin.JSObject
import app.tauri.plugin.Plugin
import java.security.KeyStore
import javax.crypto.Cipher
import javax.crypto.KeyGenerator
import javax.crypto.SecretKey
import javax.crypto.spec.GCMParameterSpec

@InvokeArg class NameArgs { lateinit var name: String }
@InvokeArg class PairArgs { lateinit var name: String; lateinit var value: String }
@InvokeArg class UrlArgs { lateinit var url: String }

@TauriPlugin
class ShellPlugin(private val activity: Activity) : Plugin(activity) {
  private val prefs get() = activity.getSharedPreferences("offerlane-secrets", Context.MODE_PRIVATE)

  private fun key(): SecretKey {
    val store = KeyStore.getInstance(KEYSTORE).apply { load(null) }
    (store.getKey(ALIAS, null) as? SecretKey)?.let { return it }
    val spec = KeyGenParameterSpec.Builder(ALIAS, KeyProperties.PURPOSE_ENCRYPT or KeyProperties.PURPOSE_DECRYPT)
      .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
      .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
      .setKeySize(256)
      .build()
    return KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES, KEYSTORE).apply { init(spec) }.generateKey()
  }

  private fun run(invoke: Invoke, what: String, body: () -> Unit) {
    try { body() } catch (e: Exception) { invoke.reject("$what failed (${e.javaClass.simpleName})") }
  }

  @Command
  fun secretWrite(invoke: Invoke) = run(invoke, "save") {
    val a = invoke.parseArgs(PairArgs::class.java)
    val c = Cipher.getInstance(AES_GCM).apply { init(Cipher.ENCRYPT_MODE, key()); updateAAD(a.name.toByteArray()) }
    val sealed = c.iv + c.doFinal(a.value.toByteArray())
    // commit, not apply: the caller is told it's saved only once it is on disk.
    if (!prefs.edit().putString(a.name, Base64.encodeToString(sealed, Base64.NO_WRAP)).commit()) error("not written")
    invoke.resolve()
  }

  @Command
  fun secretRead(invoke: Invoke) = run(invoke, "read") {
    val a = invoke.parseArgs(NameArgs::class.java)
    val out = JSObject()
    prefs.getString(a.name, null)?.let {
      val sealed = Base64.decode(it, Base64.NO_WRAP)
      val c = Cipher.getInstance(AES_GCM).apply {
        init(Cipher.DECRYPT_MODE, key(), GCMParameterSpec(128, sealed, 0, IV))
        updateAAD(a.name.toByteArray())
      }
      out.put("value", String(c.doFinal(sealed, IV, sealed.size - IV)))
    }
    invoke.resolve(out)
  }

  @Command
  fun secretDelete(invoke: Invoke) = run(invoke, "delete") {
    val a = invoke.parseArgs(NameArgs::class.java)
    if (!prefs.edit().remove(a.name).commit()) error("not removed")
    invoke.resolve()
  }

  /** A job posting or "Get a key" link: web pages only, in the person's browser. */
  @Command
  fun openUrl(invoke: Invoke) = run(invoke, "open") {
    val u = Uri.parse(invoke.parseArgs(UrlArgs::class.java).url)
    if (u.scheme == "https" || u.scheme == "http") activity.startActivity(Intent(Intent.ACTION_VIEW, u).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
    invoke.resolve()
  }

  private companion object {
    const val KEYSTORE = "AndroidKeyStore"
    const val ALIAS = "offerlane-secrets-v1"
    const val AES_GCM = "AES/GCM/NoPadding"
    const val IV = 12
  }
}
