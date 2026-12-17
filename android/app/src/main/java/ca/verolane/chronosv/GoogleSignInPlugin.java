package ca.verolane.chronosv;

import android.util.Log;

import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetGoogleIdOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.UUID;
import java.util.concurrent.Executors;

/**
 * Native Google sign-in via Android Credential Manager (prep, 2026-12-17).
 *
 * Returns a Google ID token plus the RAW nonce to the WebView, which
 * exchanges them with Supabase auth.signInWithIdToken. Google receives
 * the SHA-256 hex of the nonce (per Google/Supabase guidance); Supabase
 * verifies the raw nonce against the token's nonce claim.
 *
 * NOT yet registered in MainActivity and the Gradle dependencies are
 * not in this repo (android/ here is a partial shell). To ship it, see
 * docs/native-google-signin.md: add the Credential Manager + googleid
 * dependencies, register this plugin in MainActivity, create the Google
 * Cloud OAuth clients, and enable the Supabase Google provider.
 */
@CapacitorPlugin(name = "ChronosGoogleSignIn")
public class GoogleSignInPlugin extends Plugin {

    private static final String TAG = "ChronosGoogleSignIn";

    @PluginMethod
    public void signIn(PluginCall call) {
        String serverClientId = call.getString("serverClientId");
        if (serverClientId == null || serverClientId.trim().isEmpty()) {
            call.reject("Google sign-in is not configured yet.");
            return;
        }

        String rawNonce = UUID.randomUUID().toString();
        String hashedNonce;
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] hash = digest.digest(rawNonce.getBytes(StandardCharsets.UTF_8));
            StringBuilder hex = new StringBuilder(hash.length * 2);
            for (byte b : hash) hex.append(String.format("%02x", b));
            hashedNonce = hex.toString();
        } catch (Exception e) {
            call.reject("Google sign-in failed. Please try again.");
            return;
        }

        GetGoogleIdOption googleIdOption = new GetGoogleIdOption.Builder()
            .setFilterByAuthorizedAccounts(false)
            .setServerClientId(serverClientId.trim())
            .setAutoSelectEnabled(false)
            .setNonce(hashedNonce)
            .build();

        GetCredentialRequest request = new GetCredentialRequest.Builder()
            .addCredentialOption(googleIdOption)
            .build();

        CredentialManager credentialManager =
            CredentialManager.create(getContext());

        credentialManager.getCredentialAsync(
            getContext(),
            request,
            null,
            Executors.newSingleThreadExecutor(),
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override
                public void onResult(GetCredentialResponse response) {
                    Credential credential = response.getCredential();
                    if (credential instanceof CustomCredential
                        && GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
                            .equals(credential.getType())) {
                        try {
                            GoogleIdTokenCredential googleCredential =
                                GoogleIdTokenCredential.createFrom(
                                    ((CustomCredential) credential).getData());
                            JSObject result = new JSObject();
                            result.put("idToken", googleCredential.getIdToken());
                            result.put("nonce", rawNonce);
                            call.resolve(result);
                        } catch (Exception e) {
                            Log.e(TAG, "Could not read Google ID token", e);
                            call.reject("Google sign-in failed. Please try again.");
                        }
                    } else {
                        call.reject("Google sign-in failed. Please try again.");
                    }
                }

                @Override
                public void onError(GetCredentialException e) {
                    if (e instanceof GetCredentialCancellationException) {
                        call.reject("Google sign-in was cancelled.");
                    } else {
                        Log.e(TAG, "Credential Manager error", e);
                        call.reject("Google sign-in failed. Please try again.");
                    }
                }
            });
    }
}
