<script lang="ts">
  let { data } = $props();
</script>

<svelte:head><title>atlas — sign in</title></svelte:head>

<section class="login">
  <h1>Sign in</h1>
  <p class="lead">
    The portfolio is public. Sign in with Forgejo to see the private projects your Forgejo
    account can read, and to edit diagrams for the ones it can write — grants come straight from
    Forgejo collaborators and organization teams.
  </p>
  {#if data.message}<p class="msg" role="alert">{data.message}</p>{/if}
  <div class="providers">
    {#each data.providers as p}
      <a class="btn provider p-{p.id}" href="/auth/login/{p.id}?to={encodeURIComponent(data.to)}">
        Continue with {p.label}
      </a>
    {:else}
      <p class="msg">No sign-in provider is configured on this instance.</p>
    {/each}
  </div>
</section>

<style>
  .login {
    max-width: 420px;
    margin: 3rem auto;
    display: flex;
    flex-direction: column;
    gap: 0.9rem;
  }
  h1 {
    margin: 0;
  }
  .lead {
    color: var(--muted);
    margin: 0;
  }
  .msg {
    padding: 0.6rem 0.8rem;
    border: 1px solid var(--warn);
    border-radius: 8px;
    background: color-mix(in srgb, var(--warn) 10%, var(--panel));
    margin: 0;
  }
  .providers {
    display: flex;
    flex-direction: column;
    gap: 0.5rem;
  }
  .provider {
    text-align: center;
    padding: 0.6rem;
    color: var(--text);
  }
  .provider:hover {
    text-decoration: none;
  }
  .p-forgejo:hover {
    border-color: #fb923c;
  }
  .p-github:hover {
    border-color: #e6e9f2;
  }
  .p-discord:hover {
    border-color: #5865f2;
  }
</style>
